import type { FastifyInstance } from 'fastify';
import type { AdminOverviewData } from '@quickxerox/shared';
import { requireAuth, requireRole } from '../middleware/auth';
import { supabaseAdmin } from '../lib/supabase';
import { sendSuccess } from '../lib/response';
import { AppError } from '../plugins/error-handler';
import { cacheGet, cacheSet, getRedisClient } from '../lib/redis';
import { getPendingReviewDbStatus } from '../lib/app-status';
import { paymentProvider } from '../services/payment-provider';
import { documentCleanupWorker } from '../workers/document-cleanup';

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    '/admin/overview',
    { preHandler: [requireAuth, requireRole('PLATFORM_ADMIN')] },
    async (request, reply) => {
      const cached = await cacheGet<AdminOverviewData>('admin:overview');
      if (cached) {
        return sendSuccess(reply, cached);
      }

      const pendingStatus = await getPendingReviewDbStatus();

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
          .eq('application_status', pendingStatus),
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

  // Operational monitoring endpoint for PLATFORM_ADMIN
  app.get(
    '/admin/operations',
    { preHandler: [requireAuth, requireRole('PLATFORM_ADMIN')] },
    async (_request, reply) => {
      const [
        dbCheck,
        storageCheck,
        pendingCleanupRes,
        failedCleanupRes,
        onlineAgentsRes,
        totalAgentsRes,
        failedPrintJobsRes,
        failedWebhooksRes,
      ] = await Promise.all([
        supabaseAdmin.from('profiles').select('id').limit(1),
        supabaseAdmin.storage.getBucket('customer-temp-docs'),
        supabaseAdmin
          .from('order_files')
          .select('id', { count: 'exact', head: true })
          .eq('file_status', 'DELETE_PENDING'),
        supabaseAdmin
          .from('order_files')
          .select('id', { count: 'exact', head: true })
          .eq('file_status', 'DELETE_PENDING')
          .gt('cleanup_attempts', 0),
        supabaseAdmin
          .from('print_agents')
          .select('id', { count: 'exact', head: true })
          .eq('is_active', true)
          .eq('is_online', true),
        supabaseAdmin
          .from('print_agents')
          .select('id', { count: 'exact', head: true })
          .eq('is_active', true),
        supabaseAdmin
          .from('print_jobs')
          .select('id', { count: 'exact', head: true })
          .eq('job_status', 'FAILED'),
        supabaseAdmin
          .from('payment_webhook_events')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'FAILED'),
      ]);

      return sendSuccess(reply, {
        apiStatus: 'ok',
        databaseConnected: !dbCheck.error,
        storageAvailable: !storageCheck.error,
        redisConnected: Boolean(getRedisClient()),
        paymentProviderConfigured: paymentProvider.isConfigured(),
        cleanupWorker: documentCleanupWorker.getStatus(),
        pendingCleanupFiles: pendingCleanupRes.count ?? 0,
        failedCleanupFiles: failedCleanupRes.count ?? 0,
        onlinePrintAgents: onlineAgentsRes.count ?? 0,
        totalActivePrintAgents: totalAgentsRes.count ?? 0,
        failedPrintJobs: failedPrintJobsRes.count ?? 0,
        failedWebhooks: failedWebhooksRes.count ?? 0,
      });
    }
  );
}
