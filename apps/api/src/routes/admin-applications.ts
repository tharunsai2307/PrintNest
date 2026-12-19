import type { FastifyInstance } from 'fastify';
import {
  adminApproveSchema,
  adminRemarksRequiredSchema,
  type AdminApplicationListItem,
  type ShopPaymentProfileRestricted,
} from '@quickxerox/shared';
import { requireAuth, requireRole } from '../middleware/auth';
import { supabaseAdmin } from '../lib/supabase';
import { sendSuccess } from '../lib/response';
import { AppError } from '../plugins/error-handler';
import { decryptSensitive } from '../lib/crypto';
import { cacheDelete, cacheGet, cacheSet } from '../lib/redis';
import { getPendingReviewDbStatus, isPendingReviewStatus } from '../lib/app-status';
import { wsHub } from '../lib/websocket';
import { loadApplicationDetail } from '../services/application-service';

export async function adminApplicationRoutes(app: FastifyInstance): Promise<void> {
  const adminGuard = [requireAuth, requireRole('PLATFORM_ADMIN')];

  // List applications with optional status & search filter
  app.get('/admin/applications', { preHandler: adminGuard }, async (request, reply) => {
    const { status, search } = request.query as { status?: string; search?: string };
    const useCache = !status && !search;

    if (useCache) {
      const cached = await cacheGet<AdminApplicationListItem[]>('admin:applications:all');
      if (cached) {
        return sendSuccess(reply, { applications: cached });
      }
    }

    let query = supabaseAdmin
      .from('shop_applications')
      .select(
        `
        id,
        reference_number,
        application_status,
        submitted_at,
        reviewed_at,
        admin_remarks,
        shop_id,
        shops!inner (
          shop_name,
          shop_status,
          city,
          state,
          profiles!inner (
            full_name,
            email
          )
        )
      `
      )
      .order('updated_at', { ascending: false });

    if (status && status !== 'ALL') {
      const resolvedStatus =
        status === 'PENDING_REVIEW' ? await getPendingReviewDbStatus() : status;
      query = query.eq('application_status', resolvedStatus);
    }

    const { data, error } = await query;
    if (error) {
      request.log.error({ err: error }, 'Failed to list admin applications');
      throw new AppError(500, 'ADMIN_APPLICATIONS_FAILED', 'Unable to load applications');
    }

    let items: AdminApplicationListItem[] = (data ?? []).map((row: Record<string, unknown>) => {
      const shop = row.shops as Record<string, unknown>;
      const owner = shop.profiles as Record<string, unknown>;
      return {
        id: String(row.id),
        reference_number: String(row.reference_number),
        application_status: row.application_status as AdminApplicationListItem['application_status'],
        submitted_at: (row.submitted_at as string | null) ?? null,
        reviewed_at: (row.reviewed_at as string | null) ?? null,
        admin_remarks: (row.admin_remarks as string | null) ?? null,
        shop_id: String(row.shop_id),
        shop_name: String(shop.shop_name),
        shop_status: shop.shop_status as AdminApplicationListItem['shop_status'],
        city: String(shop.city),
        state: String(shop.state),
        owner_name: String(owner.full_name),
        owner_email: String(owner.email),
      };
    });

    if (search?.trim()) {
      const term = search.trim().toLowerCase();
      items = items.filter(
        (item) =>
          item.shop_name.toLowerCase().includes(term) ||
          item.reference_number.toLowerCase().includes(term) ||
          item.owner_email.toLowerCase().includes(term) ||
          item.city.toLowerCase().includes(term)
      );
    }

    if (useCache) {
      await cacheSet('admin:applications:all', items, 30);
    }

    return sendSuccess(reply, { applications: items });
  });

  // Get full application detail for admin review
  app.get('/admin/applications/:id', { preHandler: adminGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const detail = await loadApplicationDetail(id, { includeSignedUrls: true });
    return sendSuccess(reply, detail);
  });

  // Restricted endpoint to view decrypted bank account number during verification
  app.get(
    '/admin/applications/:id/payment',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const adminId = request.authUser!.id;
      const detail = await loadApplicationDetail(id);

      const { data: paymentRow, error } = await supabaseAdmin
        .from('shop_payment_profiles')
        .select('*')
        .eq('shop_id', detail.shop.id)
        .maybeSingle<Record<string, unknown>>();

      if (error) {
        throw new AppError(500, 'PAYMENT_FETCH_FAILED', 'Unable to load payment details');
      }
      if (!paymentRow) {
        return sendSuccess(reply, { paymentProfile: null });
      }

      const decryptedAccount = decryptSensitive(String(paymentRow.account_number_encrypted));

      await supabaseAdmin.from('admin_audit_logs').insert({
        admin_id: adminId,
        action: 'VIEW_RESTRICTED_PAYMENT_DETAILS',
        target_type: 'SHOP_PAYMENT_PROFILE',
        target_id: String(paymentRow.id),
        remarks: `Viewed restricted bank details for application ${detail.application.reference_number}`,
      });

      const restricted: ShopPaymentProfileRestricted = {
        id: String(paymentRow.id),
        shop_id: String(paymentRow.shop_id),
        upi_id: String(paymentRow.upi_id),
        payee_name: String(paymentRow.payee_name),
        upi_qr_document_id: (paymentRow.upi_qr_document_id as string | null) ?? null,
        account_holder_name: String(paymentRow.account_holder_name),
        bank_name: String(paymentRow.bank_name),
        account_number_last4: String(paymentRow.account_number_last4),
        account_number: decryptedAccount,
        ifsc_code: String(paymentRow.ifsc_code),
        created_at: String(paymentRow.created_at),
        updated_at: String(paymentRow.updated_at),
      };

      return sendSuccess(reply, { paymentProfile: restricted });
    }
  );

  // Approve application -> sets shop_status = 'APPROVED' (NOT 'ACTIVE')
  app.post(
    '/admin/applications/:id/approve',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const adminId = request.authUser!.id;
      const { remarks } = adminApproveSchema.parse(request.body ?? {});

      const detail = await loadApplicationDetail(id);
      if (!isPendingReviewStatus(detail.application.application_status)) {
        throw new AppError(
          409,
          'INVALID_TRANSITION',
          'Only PENDING_REVIEW applications can be approved'
        );
      }

      const now = new Date().toISOString();
      const { error: appErr } = await supabaseAdmin
        .from('shop_applications')
        .update({
          application_status: 'APPROVED',
          reviewed_at: now,
          reviewed_by: adminId,
          admin_remarks: remarks ?? 'Application approved',
        })
        .eq('id', detail.application.id);

      if (appErr) {
        throw new AppError(500, 'APPROVE_FAILED', `Unable to update application: ${appErr.message}`);
      }

      // Approval !== Activation: shop becomes APPROVED and stays not accepting orders
      const { error: shopErr } = await supabaseAdmin
        .from('shops')
        .update({
          shop_status: 'APPROVED',
          approved_at: now,
          is_accepting_orders: false,
        })
        .eq('id', detail.shop.id);

      if (shopErr) {
        throw new AppError(500, 'APPROVE_SHOP_FAILED', `Unable to update shop: ${shopErr.message}`);
      }

      await Promise.all([
        supabaseAdmin.from('application_review_history').insert({
          application_id: detail.application.id,
          shop_id: detail.shop.id,
          reviewer_id: adminId,
          action: 'APPROVED',
          from_status: detail.application.application_status,
          to_status: 'APPROVED',
          remarks: remarks ?? 'Application approved by platform administrator',
        }),
        supabaseAdmin.from('admin_audit_logs').insert({
          admin_id: adminId,
          action: 'APPROVE_SHOP_APPLICATION',
          target_type: 'SHOP_APPLICATION',
          target_id: detail.application.id,
          remarks: remarks ?? `Approved ${detail.application.reference_number}`,
        }),
      ]);

      await cacheDelete('admin:overview', 'admin:applications:all');
      wsHub.notifyUser(detail.shop.owner_id, {
        type: 'APPLICATION_STATUS_CHANGED',
        applicationId: detail.application.id,
        shopId: detail.shop.id,
        status: 'APPROVED',
        timestamp: now,
      });

      const updated = await loadApplicationDetail(id, { includeSignedUrls: true });
      return sendSuccess(reply, updated);
    }
  );

  // Request changes -> requires remarks
  app.post(
    '/admin/applications/:id/request-changes',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const adminId = request.authUser!.id;
      const { remarks } = adminRemarksRequiredSchema.parse(request.body);

      const detail = await loadApplicationDetail(id);
      if (!isPendingReviewStatus(detail.application.application_status)) {
        throw new AppError(
          409,
          'INVALID_TRANSITION',
          'Changes can only be requested for PENDING_REVIEW applications'
        );
      }

      const now = new Date().toISOString();
      await supabaseAdmin
        .from('shop_applications')
        .update({
          application_status: 'CHANGES_REQUESTED',
          reviewed_at: now,
          reviewed_by: adminId,
          admin_remarks: remarks,
        })
        .eq('id', detail.application.id);

      await Promise.all([
        supabaseAdmin.from('application_review_history').insert({
          application_id: detail.application.id,
          shop_id: detail.shop.id,
          reviewer_id: adminId,
          action: 'CHANGES_REQUESTED',
          from_status: detail.application.application_status,
          to_status: 'CHANGES_REQUESTED',
          remarks,
        }),
        supabaseAdmin.from('admin_audit_logs').insert({
          admin_id: adminId,
          action: 'REQUEST_APPLICATION_CHANGES',
          target_type: 'SHOP_APPLICATION',
          target_id: detail.application.id,
          remarks,
        }),
      ]);

      await cacheDelete('admin:overview', 'admin:applications:all');
      wsHub.notifyUser(detail.shop.owner_id, {
        type: 'APPLICATION_STATUS_CHANGED',
        applicationId: detail.application.id,
        shopId: detail.shop.id,
        status: 'CHANGES_REQUESTED',
        timestamp: now,
      });

      const updated = await loadApplicationDetail(id, { includeSignedUrls: true });
      return sendSuccess(reply, updated);
    }
  );

  // Reject application -> requires remarks
  app.post(
    '/admin/applications/:id/reject',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const adminId = request.authUser!.id;
      const { remarks } = adminRemarksRequiredSchema.parse(request.body);

      const detail = await loadApplicationDetail(id);
      if (!isPendingReviewStatus(detail.application.application_status)) {
        throw new AppError(
          409,
          'INVALID_TRANSITION',
          'Only PENDING_REVIEW applications can be rejected'
        );
      }

      const now = new Date().toISOString();
      await supabaseAdmin
        .from('shop_applications')
        .update({
          application_status: 'REJECTED',
          reviewed_at: now,
          reviewed_by: adminId,
          admin_remarks: remarks,
        })
        .eq('id', detail.application.id);

      await supabaseAdmin
        .from('shops')
        .update({ shop_status: 'REJECTED', is_accepting_orders: false })
        .eq('id', detail.shop.id);

      await Promise.all([
        supabaseAdmin.from('application_review_history').insert({
          application_id: detail.application.id,
          shop_id: detail.shop.id,
          reviewer_id: adminId,
          action: 'REJECTED',
          from_status: detail.application.application_status,
          to_status: 'REJECTED',
          remarks,
        }),
        supabaseAdmin.from('admin_audit_logs').insert({
          admin_id: adminId,
          action: 'REJECT_SHOP_APPLICATION',
          target_type: 'SHOP_APPLICATION',
          target_id: detail.application.id,
          remarks,
        }),
      ]);

      await cacheDelete('admin:overview', 'admin:applications:all');
      wsHub.notifyUser(detail.shop.owner_id, {
        type: 'APPLICATION_STATUS_CHANGED',
        applicationId: detail.application.id,
        shopId: detail.shop.id,
        status: 'REJECTED',
        timestamp: now,
      });

      const updated = await loadApplicationDetail(id, { includeSignedUrls: true });
      return sendSuccess(reply, updated);
    }
  );

  // Get application review history
  app.get(
    '/admin/applications/:id/history',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const detail = await loadApplicationDetail(id);
      return sendSuccess(reply, { history: detail.history });
    }
  );

  // List shops by status (APPROVED, ACTIVE, SUSPENDED, etc.)
  app.get('/admin/shops', { preHandler: adminGuard }, async (request, reply) => {
    const { status } = request.query as { status?: string };

    let query = supabaseAdmin
      .from('shops')
      .select('*, profiles:owner_id(full_name, email)')
      .order('updated_at', { ascending: false });

    if (status && status !== 'ALL') {
      query = query.eq('shop_status', status);
    }

    const { data, error } = await query;
    if (error) {
      throw new AppError(500, 'SHOPS_FETCH_FAILED', 'Unable to load shops');
    }

    return sendSuccess(reply, { shops: data ?? [] });
  });

  // List admin audit logs
  app.get('/admin/audit-logs', { preHandler: adminGuard }, async (_request, reply) => {
    const { data, error } = await supabaseAdmin
      .from('admin_audit_logs')
      .select('*, profiles:admin_id(full_name, email)')
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      throw new AppError(500, 'AUDIT_LOGS_FAILED', 'Unable to load audit logs');
    }

    return sendSuccess(reply, { logs: data ?? [] });
  });
}
