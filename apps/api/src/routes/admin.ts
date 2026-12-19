import type { FastifyInstance } from 'fastify';
import type { AdminOverviewData } from '@quickxerox/shared';
import { requireAuth, requireRole } from '../middleware/auth';
import { supabaseAdmin } from '../lib/supabase';
import { sendSuccess } from '../lib/response';
import { AppError } from '../plugins/error-handler';

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    '/admin/overview',
    { preHandler: [requireAuth, requireRole('PLATFORM_ADMIN')] },
    async (request, reply) => {
      const [shopsRes, appsRes, ownersRes] = await Promise.all([
        supabaseAdmin.from('shops').select('id', { count: 'exact', head: true }),
        supabaseAdmin
          .from('shop_applications')
          .select('id', { count: 'exact', head: true })
          .eq('application_status', 'PENDING'),
        supabaseAdmin
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .eq('role', 'SHOP_OWNER')
          .eq('account_status', 'ACTIVE'),
      ]);

      if (shopsRes.error || appsRes.error || ownersRes.error) {
        request.log.error(
          {
            shopsError: shopsRes.error,
            appsError: appsRes.error,
            ownersError: ownersRes.error,
          },
          'Failed to fetch admin overview counts'
        );
        throw new AppError(500, 'ADMIN_OVERVIEW_FAILED', 'Unable to load platform overview');
      }

      const payload: AdminOverviewData = {
        totalShops: shopsRes.count ?? 0,
        pendingApplications: appsRes.count ?? 0,
        activeOwners: ownersRes.count ?? 0,
      };

      return sendSuccess(reply, payload);
    }
  );
}
