import type { FastifyInstance } from 'fastify';
import {
  orderTransitionSchema,
  pricingEntrySchema,
  shopSettingsUpdateSchema,
  type OrderDetailResponse,
  type OrderStatus,
  type OrderSummary,
  type OwnerOverviewData,
  type Shop,
  type ShopPricing,
} from '@quickxerox/shared';
import { requireAuth, requireRole } from '../middleware/auth';
import { supabaseAdmin } from '../lib/supabase';
import { sendSuccess } from '../lib/response';
import { AppError } from '../plugins/error-handler';
import { wsHub } from '../lib/websocket';

const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  CREATED: ['CONFIRMED', 'CANCELLED'],
  AWAITING_PAYMENT: ['CONFIRMED', 'CANCELLED', 'EXPIRED'],
  CONFIRMED: ['PRINTING', 'CANCELLED'],
  PRINTING: ['SUBMITTED_TO_PRINTER', 'READY_FOR_PICKUP', 'CANCELLED'],
  SUBMITTED_TO_PRINTER: ['READY_FOR_PICKUP', 'CANCELLED'],
  READY_FOR_PICKUP: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
  EXPIRED: [],
};

export async function getOwnerShopOrThrow(ownerId: string): Promise<Shop> {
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

export async function ownerOperationRoutes(app: FastifyInstance): Promise<void> {
  const ownerGuard = [requireAuth, requireRole('SHOP_OWNER')];

  // 1. Real-time Owner Dashboard Overview
  app.get('/owner/overview', { preHandler: ownerGuard }, async (request, reply) => {
    const shop = await getOwnerShopOrThrow(request.authUser!.id);
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayIso = startOfToday.toISOString();

    const [ordersRes, paymentsTodayRes, agentsRes] = await Promise.all([
      supabaseAdmin
        .from('orders')
        .select('id, order_status, payment_status, total_amount, created_at')
        .eq('shop_id', shop.id),
      supabaseAdmin
        .from('payments')
        .select('amount, status, confirmed_at, created_at')
        .eq('shop_id', shop.id)
        .eq('status', 'PAID')
        .gte('created_at', todayIso),
      supabaseAdmin
        .from('print_agents')
        .select('id, is_online, is_active')
        .eq('shop_id', shop.id)
        .eq('is_active', true),
    ]);

    if (ordersRes.error) {
      throw new AppError(500, 'OVERVIEW_FAILED', 'Unable to load shop overview');
    }

    const orders = (ordersRes.data ?? []) as Array<{
      order_status: OrderStatus;
      payment_status: string;
      total_amount: number;
      created_at: string;
    }>;

    let ordersToday = 0;
    let awaitingPayment = 0;
    let waitingToPrint = 0;
    let currentlyPrinting = 0;
    let readyForPickup = 0;
    let completedOrders = 0;
    let pendingPaymentPaise = 0;

    for (const o of orders) {
      if (o.created_at >= todayIso) ordersToday++;
      if (o.order_status === 'AWAITING_PAYMENT') awaitingPayment++;
      if (o.order_status === 'CONFIRMED' || o.order_status === 'CREATED') waitingToPrint++;
      if (o.order_status === 'PRINTING' || o.order_status === 'SUBMITTED_TO_PRINTER') {
        currentlyPrinting++;
      }
      if (o.order_status === 'READY_FOR_PICKUP') readyForPickup++;
      if (o.order_status === 'COMPLETED') completedOrders++;
      if (
        (o.payment_status === 'PENDING' || o.payment_status === 'PAY_AT_SHOP') &&
        o.order_status !== 'CANCELLED' &&
        o.order_status !== 'EXPIRED'
      ) {
        pendingPaymentPaise += Math.round(Number(o.total_amount) * 100);
      }
    }

    const collectedTodayPaise = (paymentsTodayRes.data ?? []).reduce(
      (sum, p) => sum + Math.round(Number(p.amount) * 100),
      0
    );

    const agents = (agentsRes.data ?? []) as Array<{ is_online: boolean }>;

    const overview: OwnerOverviewData = {
      ordersToday,
      awaitingPayment,
      waitingToPrint,
      currentlyPrinting,
      readyForPickup,
      completedOrders,
      collectedTodayInr: collectedTodayPaise / 100,
      pendingPaymentInr: pendingPaymentPaise / 100,
      printerOnlineCount: agents.filter((a) => a.is_online).length,
      printerTotalCount: agents.length,
    };

    return sendSuccess(reply, overview);
  });

  // 2. Pricing & Services Management
  app.get('/owner/pricing', { preHandler: ownerGuard }, async (request, reply) => {
    const shop = await getOwnerShopOrThrow(request.authUser!.id);
    const { data, error } = await supabaseAdmin
      .from('shop_pricing')
      .select('*')
      .eq('shop_id', shop.id)
      .order('service_type', { ascending: true });

    if (error) {
      throw new AppError(500, 'PRICING_FETCH_FAILED', 'Unable to load pricing');
    }

    return sendSuccess(reply, {
      pricing: (data ?? []) as ShopPricing[],
      minimum_order_charge: Number(shop.minimum_order_charge ?? 0),
    });
  });

  app.post('/owner/pricing', { preHandler: ownerGuard }, async (request, reply) => {
    const shop = await getOwnerShopOrThrow(request.authUser!.id);
    const body = pricingEntrySchema.parse(request.body);

    const { data, error } = await supabaseAdmin
      .from('shop_pricing')
      .insert({
        shop_id: shop.id,
        service_type: body.service_type,
        paper_size: body.paper_size,
        print_mode: body.print_mode,
        sidedness: body.sidedness,
        price_per_page: body.price_per_page,
        pricing_unit: body.pricing_unit,
        currency: 'INR',
        custom_label: body.custom_label ?? null,
        is_active: body.is_active,
      })
      .select('*')
      .single<ShopPricing>();

    if (error) {
      if (error.code === '23505') {
        throw new AppError(
          409,
          'PRICING_EXISTS',
          'A pricing rule for this exact service combination already exists'
        );
      }
      throw new AppError(500, 'PRICING_CREATE_FAILED', 'Unable to create pricing rule');
    }

    return sendSuccess(reply, { pricing: data }, 201);
  });

  app.patch('/owner/pricing/:id', { preHandler: ownerGuard }, async (request, reply) => {
    const shop = await getOwnerShopOrThrow(request.authUser!.id);
    const { id } = request.params as { id: string };
    const body = pricingEntrySchema.partial().parse(request.body);

    const { data, error } = await supabaseAdmin
      .from('shop_pricing')
      .update(body)
      .eq('id', id)
      .eq('shop_id', shop.id)
      .select('*')
      .maybeSingle<ShopPricing>();

    if (error) {
      throw new AppError(500, 'PRICING_UPDATE_FAILED', 'Unable to update pricing rule');
    }
    if (!data) {
      throw new AppError(404, 'PRICING_NOT_FOUND', 'Pricing rule not found');
    }

    return sendSuccess(reply, { pricing: data });
  });

  // 3. Shop Operational Settings
  app.patch('/owner/settings', { preHandler: ownerGuard }, async (request, reply) => {
    const shop = await getOwnerShopOrThrow(request.authUser!.id);
    const body = shopSettingsUpdateSchema.parse(request.body);

    const { data, error } = await supabaseAdmin
      .from('shops')
      .update(body)
      .eq('id', shop.id)
      .eq('owner_id', request.authUser!.id)
      .select('*')
      .single<Shop>();

    if (error || !data) {
      throw new AppError(500, 'SETTINGS_UPDATE_FAILED', 'Unable to update shop settings');
    }

    return sendSuccess(reply, { shop: data });
  });

  // 4. Paginated & Filterable Owner Orders
  app.get('/owner/orders', { preHandler: ownerGuard }, async (request, reply) => {
    const shop = await getOwnerShopOrThrow(request.authUser!.id);
    const {
      page = '1',
      limit = '20',
      search,
      status,
      payment_status,
      date,
    } = request.query as Record<string, string | undefined>;

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));
    const from = (pageNum - 1) * limitNum;
    const to = from + limitNum - 1;

    let query = supabaseAdmin
      .from('orders')
      .select('*, order_items(id, order_file_id)', { count: 'exact' })
      .eq('shop_id', shop.id)
      .order('created_at', { ascending: false })
      .range(from, to);

    if (status && status !== 'ALL') query = query.eq('order_status', status);
    if (payment_status && payment_status !== 'ALL') {
      query = query.eq('payment_status', payment_status);
    }
    if (search?.trim()) {
      query = query.ilike('order_number', `%${search.trim()}%`);
    }
    if (date?.trim()) {
      query = query
        .gte('created_at', `${date.trim()}T00:00:00.000Z`)
        .lte('created_at', `${date.trim()}T23:59:59.999Z`);
    }

    const { data: orders, count, error } = await query;
    if (error) {
      throw new AppError(500, 'OWNER_ORDERS_FAILED', 'Unable to load orders');
    }

    const summaries: OrderSummary[] = (orders ?? []).map((row: Record<string, unknown>) => {
      const items =
        (row.order_items as Array<{ id: string; order_file_id: string }> | undefined) ?? [];
      const uniqueFiles = new Set(items.map((i) => i.order_file_id));
      return {
        id: String(row.id),
        shop_id: String(row.shop_id),
        order_number: String(row.order_number),
        order_status: row.order_status as OrderSummary['order_status'],
        payment_method: row.payment_method as OrderSummary['payment_method'],
        payment_status: row.payment_status as OrderSummary['payment_status'],
        total_amount: Number(row.total_amount),
        currency: 'INR',
        customer_note: (row.customer_note as string | null) ?? null,
        item_count: items.length,
        file_count: uniqueFiles.size,
        created_at: String(row.created_at),
        updated_at: String(row.updated_at),
      };
    });

    return sendSuccess(reply, {
      orders: summaries,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total: count ?? summaries.length,
      },
    });
  });

  // 5. Order Detail (strictly scoped to owner's shop)
  app.get('/owner/orders/:id', { preHandler: ownerGuard }, async (request, reply) => {
    const shop = await getOwnerShopOrThrow(request.authUser!.id);
    const { id } = request.params as { id: string };

    const { data: order, error } = await supabaseAdmin
      .from('orders')
      .select('*')
      .eq('id', id)
      .eq('shop_id', shop.id)
      .maybeSingle<Record<string, unknown>>();

    if (error) {
      throw new AppError(500, 'ORDER_FETCH_FAILED', 'Unable to load order');
    }
    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
    }

    const [itemsRes, filesRes, historyRes, jobsRes, paymentsRes, receiptRes] = await Promise.all([
      supabaseAdmin.from('order_items').select('*').eq('order_id', id),
      supabaseAdmin
        .from('order_files')
        .select('id, original_filename, mime_type, file_size_bytes, page_count, file_status')
        .eq('order_id', id)
        .eq('shop_id', shop.id),
      supabaseAdmin
        .from('order_status_history')
        .select('*')
        .eq('order_id', id)
        .order('created_at', { ascending: true }),
      supabaseAdmin
        .from('print_jobs')
        .select('*')
        .eq('order_id', id)
        .order('created_at', { ascending: false }),
      supabaseAdmin
        .from('payments')
        .select('*')
        .eq('order_id', id)
        .order('created_at', { ascending: false }),
      supabaseAdmin.from('receipts').select('*').eq('order_id', id).maybeSingle(),
    ]);

    const detail: OrderDetailResponse = {
      order: {
        id: String(order.id),
        shop_id: String(order.shop_id),
        order_number: String(order.order_number),
        order_status: order.order_status as OrderDetailResponse['order']['order_status'],
        payment_method: order.payment_method as OrderDetailResponse['order']['payment_method'],
        payment_status: order.payment_status as OrderDetailResponse['order']['payment_status'],
        subtotal_amount: Number(order.subtotal_amount),
        minimum_order_charge: Number(order.minimum_order_charge),
        total_amount: Number(order.total_amount),
        currency: 'INR',
        customer_note: (order.customer_note as string | null) ?? null,
        created_at: String(order.created_at),
        updated_at: String(order.updated_at),
      },
      items: (itemsRes.data ?? []) as OrderDetailResponse['items'],
      files: (filesRes.data ?? []) as OrderDetailResponse['files'],
      statusHistory: (historyRes.data ?? []) as OrderDetailResponse['statusHistory'],
      printJobs: (jobsRes.data ?? []) as OrderDetailResponse['printJobs'],
      payments: (paymentsRes.data ?? []) as OrderDetailResponse['payments'],
      receipt: (receiptRes.data ?? null) as OrderDetailResponse['receipt'],
    };

    return sendSuccess(reply, detail);
  });

  // 6. Enforced Order State Machine Transitions
  app.post('/owner/orders/:id/transition', { preHandler: ownerGuard }, async (request, reply) => {
    const shop = await getOwnerShopOrThrow(request.authUser!.id);
    const { id } = request.params as { id: string };
    const { to_status, remarks } = orderTransitionSchema.parse(request.body);

    const { data: order } = await supabaseAdmin
      .from('orders')
      .select('*')
      .eq('id', id)
      .eq('shop_id', shop.id)
      .maybeSingle<Record<string, unknown>>();

    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
    }

    const fromStatus = order.order_status as OrderStatus;
    const allowed = ALLOWED_ORDER_TRANSITIONS[fromStatus] ?? [];
    if (!allowed.includes(to_status)) {
      throw new AppError(
        409,
        'INVALID_ORDER_TRANSITION',
        `Cannot transition order from ${fromStatus} to ${to_status}`
      );
    }

    // Online payment orders MUST be PAID before entering CONFIRMED / PRINTING
    if (
      order.payment_method === 'ONLINE_PAYMENT' &&
      order.payment_status !== 'PAID' &&
      to_status !== 'CANCELLED'
    ) {
      throw new AppError(
        409,
        'PAYMENT_REQUIRED',
        'Online payment orders cannot be confirmed or printed until payment is verified'
      );
    }

    if (to_status === 'CANCELLED' && (!remarks || remarks.trim().length < 3)) {
      throw new AppError(400, 'REMARKS_REQUIRED', 'Please provide a cancellation reason');
    }

    const { data: updated, error: updateErr } = await supabaseAdmin
      .from('orders')
      .update({ order_status: to_status })
      .eq('id', id)
      .eq('shop_id', shop.id)
      .select('*')
      .single();

    if (updateErr || !updated) {
      throw new AppError(500, 'ORDER_UPDATE_FAILED', 'Unable to update order status');
    }

    // Zero-Persistent-Document Policy: mark customer files DELETE_PENDING only after
    // COMPLETED (handover confirmed) or CANCELLED.
    if (to_status === 'COMPLETED' || to_status === 'CANCELLED') {
      await supabaseAdmin
        .from('order_files')
        .update({
          file_status: 'DELETE_PENDING',
          deletion_requested_at: new Date().toISOString(),
        })
        .eq('order_id', id)
        .eq('shop_id', shop.id)
        .eq('file_status', 'AVAILABLE');
    }

    await supabaseAdmin.from('order_status_history').insert({
      order_id: id,
      shop_id: shop.id,
      actor_id: request.authUser!.id,
      actor_type: 'SHOP_OWNER',
      from_status: fromStatus,
      to_status,
      remarks: remarks ?? null,
    });

    wsHub.notifyUser(shop.owner_id, {
      type: 'ORDER_CREATED',
      shopId: shop.id,
      orderId: id,
      status: to_status,
      timestamp: new Date().toISOString(),
    });

    return sendSuccess(reply, { order: updated });
  });

  // 7. Short-lived signed URL for Owner Browser Print Preview (strict ownership & availability check)
  app.get(
    '/owner/orders/:id/files/:fileId/preview',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const shop = await getOwnerShopOrThrow(request.authUser!.id);
      const { id, fileId } = request.params as { id: string; fileId: string };

      const { data: file } = await supabaseAdmin
        .from('order_files')
        .select('id, shop_id, order_id, original_filename, mime_type, file_status, storage_bucket, storage_key, deleted_at')
        .eq('id', fileId)
        .eq('order_id', id)
        .eq('shop_id', shop.id)
        .maybeSingle<Record<string, unknown>>();

      if (!file) {
        throw new AppError(404, 'FILE_NOT_FOUND', 'Order file not found');
      }
      if (file.file_status !== 'AVAILABLE' || file.deleted_at !== null) {
        throw new AppError(410, 'FILE_UNAVAILABLE', 'This document is no longer available');
      }

      const { data: signed, error: signErr } = await supabaseAdmin.storage
        .from(String(file.storage_bucket))
        .createSignedUrl(String(file.storage_key), 120);

      if (signErr || !signed?.signedUrl) {
        throw new AppError(500, 'SIGNED_URL_FAILED', 'Unable to generate document preview link');
      }

      return sendSuccess(reply, {
        signed_url: signed.signedUrl,
        original_filename: String(file.original_filename),
        mime_type: String(file.mime_type),
        expires_in_seconds: 120,
      });
    }
  );
}
