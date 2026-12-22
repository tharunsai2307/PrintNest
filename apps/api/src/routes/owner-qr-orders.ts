import type { FastifyInstance } from 'fastify';
import type { Shop, ShopQrCode } from '@quickxerox/shared';
import { requireAuth, requireRole } from '../middleware/auth';
import { supabaseAdmin } from '../lib/supabase';
import { sendSuccess } from '../lib/response';
import { resolvePublicAppUrl } from '../lib/public-url';
import { AppError } from '../plugins/error-handler';

export async function ownerQrAndOrderRoutes(app: FastifyInstance): Promise<void> {
  const ownerGuard = [requireAuth, requireRole('SHOP_OWNER')];

  async function getOwnerShop(ownerId: string): Promise<Shop> {
    const { data: shop, error } = await supabaseAdmin
      .from('shops')
      .select('*')
      .eq('owner_id', ownerId)
      .maybeSingle<Shop>();

    if (error) {
      throw new AppError(500, 'SHOP_FETCH_FAILED', 'Unable to load your shop');
    }
    if (!shop) {
      throw new AppError(404, 'SHOP_NOT_FOUND', 'No shop found for your account');
    }
    return shop;
  }

  // Get owner's QR code state
  app.get('/owner/qr', { preHandler: ownerGuard }, async (request, reply) => {
    const shop = await getOwnerShop(request.authUser!.id);

    const { data: activeQr } = await supabaseAdmin
      .from('shop_qr_codes')
      .select('*')
      .eq('shop_id', shop.id)
      .eq('is_active', true)
      .maybeSingle<ShopQrCode>();

    const resolvedBase = resolvePublicAppUrl(request);
    const liveQrUrl = `${resolvedBase}/shop/${shop.public_slug}`;
    const normalizedQr = activeQr
      ? {
          ...activeQr,
          qr_url:
            activeQr.qr_url.includes('localhost') || activeQr.qr_url.includes('127.0.0.1')
              ? liveQrUrl
              : activeQr.qr_url,
        }
      : null;

    return sendSuccess(reply, {
      shop: {
        id: shop.id,
        shop_name: shop.shop_name,
        public_slug: shop.public_slug,
        shop_status: shop.shop_status,
        is_accepting_orders: shop.is_accepting_orders,
      },
      qr: normalizedQr,
    });
  });

  // Generate (or regenerate) stable public QR code for an ACTIVE shop
  app.post('/owner/qr/generate', { preHandler: ownerGuard }, async (request, reply) => {
    const shop = await getOwnerShop(request.authUser!.id);
    const { regenerate } = (request.body as { regenerate?: boolean } | undefined) ?? {};

    if (shop.shop_status !== 'ACTIVE') {
      throw new AppError(
        403,
        'SHOP_NOT_ACTIVE',
        'Only ACTIVE shops can generate customer QR codes. Your shop must be activated by a platform administrator first.'
      );
    }

    const { data: existingQr } = await supabaseAdmin
      .from('shop_qr_codes')
      .select('*')
      .eq('shop_id', shop.id)
      .eq('is_active', true)
      .maybeSingle<ShopQrCode>();

    if (existingQr && !regenerate) {
      return sendSuccess(reply, { qr: existingQr });
    }

    let nextVersion = 1;
    if (existingQr) {
      nextVersion = existingQr.version + 1;
      await supabaseAdmin
        .from('shop_qr_codes')
        .update({ is_active: false, deactivated_at: new Date().toISOString() })
        .eq('id', existingQr.id);
    } else {
      const { data: latest } = await supabaseAdmin
        .from('shop_qr_codes')
        .select('version')
        .eq('shop_id', shop.id)
        .order('version', { ascending: false })
        .limit(1)
        .maybeSingle<{ version: number }>();
      if (latest) nextVersion = latest.version + 1;
    }

    const publicUrl = `${resolvePublicAppUrl(request)}/shop/${shop.public_slug}`;

    const { data: created, error } = await supabaseAdmin
      .from('shop_qr_codes')
      .insert({
        shop_id: shop.id,
        public_slug: shop.public_slug,
        qr_url: publicUrl,
        is_active: true,
        version: nextVersion,
      })
      .select('*')
      .single<ShopQrCode>();

    if (error || !created) {
      request.log.error({ err: error }, 'Failed to generate shop QR code');
      throw new AppError(500, 'QR_GENERATE_FAILED', 'Unable to generate QR code');
    }

    return sendSuccess(reply, { qr: created }, 201);
  });

  // Deactivate active QR code
  app.post('/owner/qr/deactivate', { preHandler: ownerGuard }, async (request, reply) => {
    const shop = await getOwnerShop(request.authUser!.id);

    await supabaseAdmin
      .from('shop_qr_codes')
      .update({ is_active: false, deactivated_at: new Date().toISOString() })
      .eq('shop_id', shop.id)
      .eq('is_active', true);

    return sendSuccess(reply, { deactivated: true });
  });
}
