import type { FastifyInstance } from 'fastify';
import type { Shop } from '@quickxerox/shared';
import { requireAuth, requireRole } from '../middleware/auth';
import { supabaseAdmin } from '../lib/supabase';
import { sendSuccess } from '../lib/response';
import { AppError } from '../plugins/error-handler';

export async function shopRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    '/shops/me',
    { preHandler: [requireAuth, requireRole('SHOP_OWNER')] },
    async (request, reply) => {
      const ownerId = request.authUser!.id;

      const { data: shop, error } = await supabaseAdmin
        .from('shops')
        .select('*')
        .eq('owner_id', ownerId)
        .maybeSingle<Shop>();

      if (error) {
        request.log.error({ err: error }, 'Failed to fetch owner shop');
        throw new AppError(500, 'SHOP_FETCH_FAILED', 'Unable to load shop details');
      }

      return sendSuccess(reply, { shop: shop ?? null });
    }
  );
}
