import type { FastifyInstance } from 'fastify';
import { adminRemarksRequiredSchema, adminShopActionSchema, type Shop } from '@quickxerox/shared';
import { requireAuth, requireRole } from '../middleware/auth';
import { supabaseAdmin } from '../lib/supabase';
import { sendSuccess } from '../lib/response';
import { AppError } from '../plugins/error-handler';
import { cacheDelete } from '../lib/redis';

export async function adminShopRoutes(app: FastifyInstance): Promise<void> {
  const adminGuard = [requireAuth, requireRole('PLATFORM_ADMIN')];

  // Activate an APPROVED shop (only APPROVED -> ACTIVE)
  app.post('/admin/shops/:id/activate', { preHandler: adminGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const adminId = request.authUser!.id;
    const { remarks } = adminShopActionSchema.parse(request.body ?? {});

    const { data: shop, error } = await supabaseAdmin
      .from('shops')
      .select('*')
      .eq('id', id)
      .maybeSingle<Shop>();

    if (error) {
      throw new AppError(500, 'SHOP_FETCH_FAILED', 'Unable to load shop');
    }
    if (!shop) {
      throw new AppError(404, 'SHOP_NOT_FOUND', 'Shop not found');
    }
    if (shop.shop_status !== 'APPROVED') {
      throw new AppError(
        409,
        'INVALID_SHOP_TRANSITION',
        `Only APPROVED shops can be activated (current status: ${shop.shop_status})`
      );
    }

    const now = new Date().toISOString();
    const { data: updated, error: updateErr } = await supabaseAdmin
      .from('shops')
      .update({
        shop_status: 'ACTIVE',
        activated_at: now,
        is_accepting_orders: true,
      })
      .eq('id', shop.id)
      .select('*')
      .single<Shop>();

    if (updateErr || !updated) {
      throw new AppError(500, 'SHOP_ACTIVATE_FAILED', 'Unable to activate shop');
    }

    await supabaseAdmin.from('admin_audit_logs').insert({
      admin_id: adminId,
      action: 'ACTIVATE_SHOP',
      target_type: 'SHOP',
      target_id: shop.id,
      remarks: remarks ?? `Activated shop ${shop.shop_name}`,
    });

    await cacheDelete('admin:overview');
    return sendSuccess(reply, { shop: updated });
  });

  // Suspend an ACTIVE or APPROVED shop (never deletes/modifies existing orders)
  app.post('/admin/shops/:id/suspend', { preHandler: adminGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const adminId = request.authUser!.id;
    const { remarks } = adminRemarksRequiredSchema.parse(request.body);

    const { data: shop, error } = await supabaseAdmin
      .from('shops')
      .select('*')
      .eq('id', id)
      .maybeSingle<Shop>();

    if (error) {
      throw new AppError(500, 'SHOP_FETCH_FAILED', 'Unable to load shop');
    }
    if (!shop) {
      throw new AppError(404, 'SHOP_NOT_FOUND', 'Shop not found');
    }
    if (shop.shop_status !== 'ACTIVE' && shop.shop_status !== 'APPROVED') {
      throw new AppError(
        409,
        'INVALID_SHOP_TRANSITION',
        `Cannot suspend shop in status ${shop.shop_status}`
      );
    }

    const { data: updated, error: updateErr } = await supabaseAdmin
      .from('shops')
      .update({
        shop_status: 'SUSPENDED',
        is_accepting_orders: false,
      })
      .eq('id', shop.id)
      .select('*')
      .single<Shop>();

    if (updateErr || !updated) {
      throw new AppError(500, 'SHOP_SUSPEND_FAILED', 'Unable to suspend shop');
    }

    await supabaseAdmin.from('admin_audit_logs').insert({
      admin_id: adminId,
      action: 'SUSPEND_SHOP',
      target_type: 'SHOP',
      target_id: shop.id,
      remarks,
    });

    await cacheDelete('admin:overview');
    return sendSuccess(reply, { shop: updated });
  });
}
