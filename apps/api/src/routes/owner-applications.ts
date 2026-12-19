import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  applicationPatchSchema,
  documentUploadMetaSchema,
  paymentInfoSchema,
  shopInfoSchema,
  type DayOfWeek,
  type OpeningHours,
  type Shop,
  type ShopApplication,
} from '@quickxerox/shared';
import { requireAuth, requireRole } from '../middleware/auth';
import { supabaseAdmin } from '../lib/supabase';
import { sendSuccess } from '../lib/response';
import { AppError } from '../plugins/error-handler';
import { encryptSensitive } from '../lib/crypto';
import { cacheDelete } from '../lib/redis';
import { getPendingReviewDbStatus } from '../lib/app-status';
import { wsHub } from '../lib/websocket';
import { loadApplicationDetail } from '../services/application-service';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

function hasValidMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 4) return false;
  if (mimeType === 'application/pdf') {
    return buffer.subarray(0, 4).toString('ascii') === '%PDF';
  }
  if (mimeType === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mimeType === 'image/webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

function defaultOpeningHours(): OpeningHours {
  const days: DayOfWeek[] = [
    'monday',
    'tuesday',
    'wednesday',
    'thursday',
    'friday',
    'saturday',
    'sunday',
  ];
  const hours: OpeningHours = {};
  for (const day of days) {
    hours[day] = {
      open: '09:00',
      close: '21:00',
      closed: day === 'sunday',
    };
  }
  return hours;
}

function slugifyShopName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base || 'shop'}-${suffix}`;
}

export async function ownerApplicationRoutes(app: FastifyInstance): Promise<void> {
  const ownerGuard = [requireAuth, requireRole('SHOP_OWNER')];

  // Create a draft shop & application
  app.post('/owner/applications', { preHandler: ownerGuard }, async (request, reply) => {
    const owner = request.authUser!;

    // Check for existing active/draft shop for this owner
    const { data: existingShop } = await supabaseAdmin
      .from('shops')
      .select('id')
      .eq('owner_id', owner.id)
      .maybeSingle<{ id: string }>();

    let shopId = existingShop?.id;

    if (shopId) {
      const { data: existingApp } = await supabaseAdmin
        .from('shop_applications')
        .select('id, application_status')
        .eq('shop_id', shopId)
        .in('application_status', ['DRAFT', 'PENDING_REVIEW', 'CHANGES_REQUESTED', 'APPROVED'])
        .maybeSingle<{ id: string; application_status: string }>();

      if (existingApp) {
        const detail = await loadApplicationDetail(existingApp.id, {
          ownerId: owner.id,
          includeSignedUrls: true,
        });
        return sendSuccess(reply, detail, 200);
      }
    } else {
      const { data: newShop, error: shopErr } = await supabaseAdmin
        .from('shops')
        .insert({
          owner_id: owner.id,
          shop_name: 'Untitled Shop',
          public_slug: slugifyShopName(owner.profile.full_name),
          contact_number: owner.profile.phone ?? '',
          email: owner.email,
          address: '',
          city: '',
          state: '',
          pincode: '',
          opening_hours: defaultOpeningHours(),
          shop_status: 'DRAFT',
          is_accepting_orders: false,
        })
        .select('id')
        .single<{ id: string }>();

      if (shopErr || !newShop) {
        request.log.error({ err: shopErr }, 'Failed to initialize draft shop');
        throw new AppError(500, 'SHOP_CREATE_FAILED', 'Unable to initialize shop draft');
      }
      shopId = newShop.id;
    }

    const referenceNumber = `QX-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const { data: createdApp, error: appErr } = await supabaseAdmin
      .from('shop_applications')
      .insert({
        shop_id: shopId,
        reference_number: referenceNumber,
        application_status: 'DRAFT',
      })
      .select('id')
      .single<{ id: string }>();

    if (appErr || !createdApp) {
      request.log.error({ err: appErr }, 'Failed to create draft application');
      throw new AppError(500, 'APPLICATION_CREATE_FAILED', 'Unable to create application draft');
    }

    const detail = await loadApplicationDetail(createdApp.id, {
      ownerId: owner.id,
      includeSignedUrls: true,
    });
    return sendSuccess(reply, detail, 201);
  });

  // List owner's applications
  app.get('/owner/applications', { preHandler: ownerGuard }, async (request, reply) => {
    const ownerId = request.authUser!.id;
    const { data: shops } = await supabaseAdmin
      .from('shops')
      .select('id')
      .eq('owner_id', ownerId);

    const shopIds = (shops ?? []).map((s) => s.id as string);
    if (shopIds.length === 0) {
      return sendSuccess(reply, { applications: [] });
    }

    const { data: applications, error } = await supabaseAdmin
      .from('shop_applications')
      .select('*')
      .in('shop_id', shopIds)
      .order('created_at', { ascending: false });

    if (error) {
      throw new AppError(500, 'APPLICATIONS_FETCH_FAILED', 'Unable to fetch applications');
    }

    return sendSuccess(reply, { applications: applications ?? [] });
  });

  // Get single application detail
  app.get('/owner/applications/:id', { preHandler: ownerGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const detail = await loadApplicationDetail(id, {
      ownerId: request.authUser!.id,
      includeSignedUrls: true,
    });
    return sendSuccess(reply, detail);
  });

  // Save draft / edit requested changes
  app.patch('/owner/applications/:id', { preHandler: ownerGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const ownerId = request.authUser!.id;
    const body = applicationPatchSchema.parse(request.body);

    const current = await loadApplicationDetail(id, { ownerId });
    if (
      current.application.application_status !== 'DRAFT' &&
      current.application.application_status !== 'CHANGES_REQUESTED'
    ) {
      throw new AppError(
        409,
        'APPLICATION_LOCKED',
        'Only DRAFT or CHANGES_REQUESTED applications can be edited'
      );
    }

    // 1. Update shop info if provided
    if (body.shop) {
      const updatePayload: Record<string, unknown> = { ...body.shop };
      if (body.shop.shop_name && current.shop.shop_name === 'Untitled Shop') {
        updatePayload.public_slug = slugifyShopName(body.shop.shop_name);
      }
      const { error: shopUpdateErr } = await supabaseAdmin
        .from('shops')
        .update(updatePayload)
        .eq('id', current.shop.id)
        .eq('owner_id', ownerId);

      if (shopUpdateErr) {
        request.log.error({ err: shopUpdateErr }, 'Failed to update shop draft');
        throw new AppError(500, 'SHOP_UPDATE_FAILED', 'Unable to save shop information');
      }
    }

    // 2. Replace pricing entries if provided
    if (body.pricing) {
      const { error: delErr } = await supabaseAdmin
        .from('shop_pricing')
        .delete()
        .eq('shop_id', current.shop.id);

      if (delErr) {
        throw new AppError(500, 'PRICING_SAVE_FAILED', 'Unable to update pricing configuration');
      }

      if (body.pricing.length > 0) {
        const rows = body.pricing.map((entry) => ({
          shop_id: current.shop.id,
          service_type: entry.service_type,
          paper_size: entry.paper_size,
          print_mode: entry.print_mode,
          sidedness: entry.sidedness,
          price_per_page: entry.price_per_page,
          pricing_unit: entry.pricing_unit,
          currency: 'INR',
          custom_label: entry.custom_label ?? null,
          is_active: entry.is_active,
        }));

        const { error: insertErr } = await supabaseAdmin
          .from('shop_pricing')
          .insert(rows);

        if (insertErr) {
          request.log.error({ err: insertErr }, 'Failed to insert pricing rows');
          throw new AppError(400, 'PRICING_INVALID', 'Duplicate or invalid pricing entries');
        }
      }
    }

    // 3. Upsert payment profile if complete payment fields provided
    if (body.payment) {
      const existing = current.paymentProfile;
      const merged = {
        upi_id: body.payment.upi_id ?? existing?.upi_id ?? '',
        payee_name: body.payment.payee_name ?? existing?.payee_name ?? '',
        upi_qr_document_id:
          body.payment.upi_qr_document_id !== undefined
            ? body.payment.upi_qr_document_id
            : existing?.upi_qr_document_id ?? null,
        account_holder_name:
          body.payment.account_holder_name ?? existing?.account_holder_name ?? '',
        bank_name: body.payment.bank_name ?? existing?.bank_name ?? '',
        ifsc_code: (body.payment.ifsc_code ?? existing?.ifsc_code ?? '').toUpperCase(),
      };

      // Require full payment validation when account_number is provided or creating new profile
      if (body.payment.account_number || !existing) {
        const validated = paymentInfoSchema.parse({
          ...merged,
          account_number: body.payment.account_number ?? '',
        });
        const encryptedAccount = encryptSensitive(validated.account_number);
        const last4 = validated.account_number.slice(-4);

        const { error: payErr } = await supabaseAdmin
          .from('shop_payment_profiles')
          .upsert(
            {
              shop_id: current.shop.id,
              upi_id: validated.upi_id,
              payee_name: validated.payee_name,
              upi_qr_document_id: validated.upi_qr_document_id ?? null,
              account_holder_name: validated.account_holder_name,
              bank_name: validated.bank_name,
              account_number_encrypted: encryptedAccount,
              account_number_last4: last4,
              ifsc_code: validated.ifsc_code,
            },
            { onConflict: 'shop_id' }
          );

        if (payErr) {
          request.log.error({ err: payErr }, 'Failed to save payment profile');
          throw new AppError(500, 'PAYMENT_SAVE_FAILED', 'Unable to save payment profile');
        }
      } else {
        const { error: payUpdateErr } = await supabaseAdmin
          .from('shop_payment_profiles')
          .update(merged)
          .eq('shop_id', current.shop.id);

        if (payUpdateErr) {
          throw new AppError(500, 'PAYMENT_SAVE_FAILED', 'Unable to update payment profile');
        }
      }
    }

    const updated = await loadApplicationDetail(id, { ownerId, includeSignedUrls: true });
    return sendSuccess(reply, updated);
  });

  // Upload verification document or UPI QR image to private storage
  app.post(
    '/owner/applications/:id/documents',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const ownerId = request.authUser!.id;
      const detail = await loadApplicationDetail(id, { ownerId });

      if (
        detail.application.application_status !== 'DRAFT' &&
        detail.application.application_status !== 'CHANGES_REQUESTED'
      ) {
        throw new AppError(
          409,
          'APPLICATION_LOCKED',
          'Documents can only be uploaded while in DRAFT or CHANGES_REQUESTED status'
        );
      }

      const file = await request.file();
      if (!file) {
        throw new AppError(400, 'FILE_REQUIRED', 'No file uploaded');
      }

      const docTypeField = file.fields?.document_type;
      const rawDocType =
        docTypeField && 'value' in docTypeField ? String(docTypeField.value) : 'OTHER';
      const { document_type } = documentUploadMetaSchema.parse({ document_type: rawDocType });

      if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
        throw new AppError(
          400,
          'INVALID_FILE_TYPE',
          'Only PDF, JPEG, PNG, and WEBP files are allowed'
        );
      }

      const buffer = await file.toBuffer();
      if (buffer.length === 0 || buffer.length > MAX_FILE_BYTES) {
        throw new AppError(400, 'INVALID_FILE_SIZE', 'File size must be between 1 byte and 10 MB');
      }

      if (!hasValidMagicBytes(buffer, file.mimetype)) {
        throw new AppError(
          400,
          'INVALID_FILE_CONTENT',
          'Uploaded file content does not match its declared type'
        );
      }

      const safeName = file.filename.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);
      const storagePath = `${ownerId}/${detail.shop.id}/${crypto.randomUUID()}-${safeName}`;

      const { error: uploadErr } = await supabaseAdmin.storage
        .from('shop-verification-docs')
        .upload(storagePath, buffer, {
          contentType: file.mimetype,
          upsert: false,
        });

      if (uploadErr) {
        request.log.error({ err: uploadErr }, 'Storage upload failed');
        throw new AppError(500, 'STORAGE_UPLOAD_FAILED', 'Unable to store verification document');
      }

      const { data: docRow, error: dbErr } = await supabaseAdmin
        .from('shop_documents')
        .insert({
          shop_id: detail.shop.id,
          application_id: detail.application.id,
          owner_id: ownerId,
          document_type,
          file_name: safeName,
          mime_type: file.mimetype,
          file_size_bytes: buffer.length,
          storage_bucket: 'shop-verification-docs',
          storage_path: storagePath,
        })
        .select('*')
        .single();

      if (dbErr || !docRow) {
        await supabaseAdmin.storage.from('shop-verification-docs').remove([storagePath]);
        throw new AppError(500, 'DOCUMENT_RECORD_FAILED', 'Unable to record document metadata');
      }

      return sendSuccess(reply, { document: docRow }, 201);
    }
  );

  // Delete a verification document
  app.delete(
    '/owner/applications/:id/documents/:docId',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const { id, docId } = request.params as { id: string; docId: string };
      const ownerId = request.authUser!.id;
      const detail = await loadApplicationDetail(id, { ownerId });

      if (
        detail.application.application_status !== 'DRAFT' &&
        detail.application.application_status !== 'CHANGES_REQUESTED'
      ) {
        throw new AppError(409, 'APPLICATION_LOCKED', 'Cannot delete documents after submission');
      }

      const { data: doc } = await supabaseAdmin
        .from('shop_documents')
        .select('*')
        .eq('id', docId)
        .eq('application_id', detail.application.id)
        .eq('owner_id', ownerId)
        .maybeSingle<{ id: string; storage_bucket: string; storage_path: string }>();

      if (!doc) {
        throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found');
      }

      await supabaseAdmin.storage.from(doc.storage_bucket).remove([doc.storage_path]);
      await supabaseAdmin.from('shop_documents').delete().eq('id', doc.id);

      return sendSuccess(reply, { deleted: true });
    }
  );

  // Submit application (DRAFT -> PENDING_REVIEW)
  app.post('/owner/applications/:id/submit', { preHandler: ownerGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const ownerId = request.authUser!.id;
    const detail = await loadApplicationDetail(id, { ownerId });

    if (detail.application.application_status !== 'DRAFT') {
      throw new AppError(409, 'INVALID_TRANSITION', 'Only DRAFT applications can be submitted');
    }

    // Validate complete shop info before submission
    shopInfoSchema.parse({
      shop_name: detail.shop.shop_name,
      description: detail.shop.description,
      contact_number: detail.shop.contact_number,
      email: detail.shop.email ?? '',
      address: detail.shop.address,
      city: detail.shop.city,
      state: detail.shop.state,
      pincode: detail.shop.pincode,
      latitude: detail.shop.latitude,
      longitude: detail.shop.longitude,
      opening_hours: detail.shop.opening_hours,
    });

    if (!detail.completion.isReadyToSubmit) {
      throw new AppError(
        400,
        'APPLICATION_INCOMPLETE',
        `Please complete all required sections: ${detail.completion.missingFields.join(', ')}`
      );
    }

    const pendingStatus = await getPendingReviewDbStatus();
    const now = new Date().toISOString();
    await supabaseAdmin
      .from('shop_applications')
      .update({
        application_status: pendingStatus,
        submitted_at: now,
      })
      .eq('id', detail.application.id);

    await supabaseAdmin
      .from('shops')
      .update({ shop_status: 'PENDING_APPROVAL', is_accepting_orders: false })
      .eq('id', detail.shop.id);

    await supabaseAdmin.from('application_review_history').insert({
      application_id: detail.application.id,
      shop_id: detail.shop.id,
      reviewer_id: ownerId,
      action: 'SUBMITTED',
      from_status: 'DRAFT',
      to_status: pendingStatus,
      remarks: 'Initial application submitted by shop owner',
    });

    await cacheDelete('admin:overview', 'admin:applications:all');
    wsHub.notifyAdmins({
      type: 'APPLICATION_SUBMITTED',
      applicationId: detail.application.id,
      shopId: detail.shop.id,
      status: 'PENDING_REVIEW',
      timestamp: now,
    });

    const updated = await loadApplicationDetail(id, { ownerId, includeSignedUrls: true });
    return sendSuccess(reply, updated);
  });

  // Resubmit application (CHANGES_REQUESTED -> PENDING_REVIEW)
  app.post(
    '/owner/applications/:id/resubmit',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const ownerId = request.authUser!.id;
      const detail = await loadApplicationDetail(id, { ownerId });

      if (detail.application.application_status !== 'CHANGES_REQUESTED') {
        throw new AppError(
          409,
          'INVALID_TRANSITION',
          'Only CHANGES_REQUESTED applications can be resubmitted'
        );
      }

      if (!detail.completion.isReadyToSubmit) {
        throw new AppError(
          400,
          'APPLICATION_INCOMPLETE',
          `Please complete all required sections: ${detail.completion.missingFields.join(', ')}`
        );
      }

      const pendingStatus = await getPendingReviewDbStatus();
      const now = new Date().toISOString();
      await supabaseAdmin
        .from('shop_applications')
        .update({
          application_status: pendingStatus,
          submitted_at: now,
        })
        .eq('id', detail.application.id);

      await supabaseAdmin
        .from('shops')
        .update({ shop_status: 'PENDING_APPROVAL', is_accepting_orders: false })
        .eq('id', detail.shop.id);

      await supabaseAdmin.from('application_review_history').insert({
        application_id: detail.application.id,
        shop_id: detail.shop.id,
        reviewer_id: ownerId,
        action: 'RESUBMITTED',
        from_status: 'CHANGES_REQUESTED',
        to_status: pendingStatus,
        remarks: 'Application updated and resubmitted by shop owner',
      });

      await cacheDelete('admin:overview', 'admin:applications:all');
      wsHub.notifyAdmins({
        type: 'APPLICATION_SUBMITTED',
        applicationId: detail.application.id,
        shopId: detail.shop.id,
        status: 'PENDING_REVIEW',
        timestamp: now,
      });

      const updated = await loadApplicationDetail(id, { ownerId, includeSignedUrls: true });
      return sendSuccess(reply, updated);
    }
  );
}
