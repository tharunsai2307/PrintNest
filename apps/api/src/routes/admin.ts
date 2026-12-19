import type { FastifyInstance } from 'fastify';
import type { AdminOverviewData } from '@quickxerox/shared';
import { requireAuth, requireRole } from '../middleware/auth';
import { supabaseAdmin } from '../lib/supabase';
import { sendSuccess } from '../lib/response';
import { AppError } from '../plugins/error-handler';
import { cacheGet, cacheSet } from '../lib/redis';

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    '/admin/overview',
    { preHandler: [requireAuth, requireRole('PLATFORM_ADMIN')] },
    async (request, reply) => {
      const cached = await cacheGet<AdminOverviewData>('admin:overview');
      if (cached) {
        return sendSuccess(reply, cached);
      }

      const [
        pendingRes,
        changesRes,
        approvedRes,
        activeShopsRes,
        rejectedRes,
        suspendedRes,
        ownersRes,
      ] = await Promise.all([
        supabaseAdmin
          .from('shop_applications')
          .select('id', { count: 'exact', head: true })
          .eq('application_status', 'PENDING_REVIEW'),
        supabaseAdmin
          .from('shop_applications')
          .select('id', { count: 'exact', head: true })
          .eq('application_status', 'CHANGES_REQUESTED'),
        supabaseAdmin
          .from('shops')
          .select('id', { count: 'exact', head: true })
          .eq('shop_status', 'APPROVED'),
        supabaseAdmin
          .from('shops')
          .select('id', { count: 'exact', head: true })
          .eq('shop_status', 'ACTIVE'),
        supabaseAdmin
          .from('shop_applications')
          .select('id', { count: 'exact', head: true })
          .eq('application_status', 'REJECTED'),
        supabaseAdmin
          .from('shops')
          .select('id', { count: 'exact', head: true })
          .eq('shop_status', 'SUSPENDED'),
        supabaseAdmin
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .eq('role', 'SHOP_OWNER')
          .eq('account_status', 'ACTIVE'),
      ]);

      const firstError =
        pendingRes.error ||
        changesRes.error ||
        approvedRes.error ||
        activeShopsRes.error ||
        rejectedRes.error ||
        suspendedRes.error ||
        ownersRes.error;

      if (firstError) {
        request.log.error({ err: firstError }, 'Failed to fetch admin overview counts');
        throw new AppError(500, 'ADMIN_OVERVIEW_FAILED', 'Unable to load platform overview');
      }

      const payload: AdminOverviewData = {
        pendingApplications: pendingRes.count ?? 0,
        changesRequestedApplications: changesRes.count ?? 0,
        approvedShops: approvedRes.count ?? 0,
        activeShops: activeShopsRes.count ?? 0,
        rejectedApplications: rejectedRes.count ?? 0,
        suspendedShops: suspendedRes.count ?? 0,
        activeOwners: ownersRes.count ?? 0,
      };

      await cacheSet('admin:overview', payload, 30);
      return sendSuccess(reply, payload);
    }
  );
}
