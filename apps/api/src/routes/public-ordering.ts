import crypto from 'node:crypto';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { PDFDocument } from 'pdf-lib';
import {
  createOrderSchema,
  orderQuoteSchema,
  type CreatedOrderResponse,
  type DayOfWeek,
  type PublicOrderTracking,
  type PublicShopInfo,
  type PublicUploadedFile,
  type Shop,
  type ShopPricing,
} from '@quickxerox/shared';
import { env } from '../config/env';
import { supabaseAdmin } from '../lib/supabase';
import { sendSuccess } from '../lib/response';
import { AppError } from '../plugins/error-handler';
import { wsHub } from '../lib/websocket';
import {
  calculateServerOrderQuote,
  type ValidatedOrderFileRecord,
} from '../services/pricing-engine';

const ALLOWED_MIME_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const ALLOWED_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png']);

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
  return false;
}

function checkShopAvailability(shop: Shop): { available: boolean; reason: string | null } {
  if (shop.shop_status === 'SUSPENDED') {
    return { available: false, reason: 'This shop is currently suspended.' };
  }
  if (shop.shop_status !== 'ACTIVE') {
    return { available: false, reason: 'This shop is not active yet.' };
  }
  if (!shop.is_accepting_orders) {
    return { available: false, reason: 'This shop is currently paused and not accepting orders.' };
  }

  // Check operating hours in IST (Asia/Kolkata)
  const hours = shop.opening_hours;
  if (hours && Object.keys(hours).length > 0) {
    const nowIst = new Date(
      new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' })
    );
    const dayIndex = nowIst.getDay(); // 0 = Sunday
    const dayMap: DayOfWeek[] = [
      'sunday',
      'monday',
      'tuesday',
      'wednesday',
      'thursday',
      'friday',
      'saturday',
    ];
    const todayHours = hours[dayMap[dayIndex]];
    if (todayHours) {
      if (todayHours.closed) {
        return { available: false, reason: 'This shop is closed today.' };
      }
      const hhmm = `${String(nowIst.getHours()).padStart(2, '0')}:${String(
        nowIst.getMinutes()
      ).padStart(2, '0')}`;
      if (hhmm < todayHours.open || hhmm > todayHours.close) {
        return {
          available: false,
          reason: `This shop is currently closed (open ${todayHours.open} - ${todayHours.close}).`,
        };
      }
    }
  }

  return { available: true, reason: null };
}

async function getActiveShopAndPricing(slug: string): Promise<{
  shop: Shop;
  services: ShopPricing[];
  availability: { available: boolean; reason: string | null };
}> {
  const { data: shop, error } = await supabaseAdmin
    .from('shops')
    .select('*')
    .eq('public_slug', slug)
    .maybeSingle<Shop>();

  if (error) {
    throw new AppError(500, 'SHOP_LOOKUP_FAILED', 'Unable to load shop');
  }
  if (!shop) {
    throw new AppError(404, 'SHOP_NOT_FOUND', 'Print shop not found');
  }

  const availability = checkShopAvailability(shop);

  const { data: services } = await supabaseAdmin
    .from('shop_pricing')
    .select('*')
    .eq('shop_id', shop.id)
    .eq('is_active', true)
    .order('service_type', { ascending: true });

  return {
    shop,
    services: (services ?? []) as ShopPricing[],
    availability,
  };
}

export async function publicOrderingRoutes(app: FastifyInstance): Promise<void> {
  // 1. Get public shop details & availability
  app.get('/public/shops/:slug', async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const { shop, services, availability } = await getActiveShopAndPricing(slug);

    const payload: PublicShopInfo = {
      shop_name: shop.shop_name,
      public_slug: shop.public_slug,
      description: shop.description,
      contact_number: shop.contact_number,
      address: shop.address,
      city: shop.city,
      state: shop.state,
      pincode: shop.pincode,
      opening_hours: shop.opening_hours,
      is_available: availability.available,
      unavailable_reason: availability.reason,
      minimum_order_charge: Number(shop.minimum_order_charge ?? 0),
      services: services.map((s) => ({
        id: s.id,
        service_type: s.service_type,
        paper_size: s.paper_size,
        print_mode: s.print_mode,
        sidedness: s.sidedness,
        price_per_page: Number(s.price_per_page),
        pricing_unit: s.pricing_unit,
        custom_label: s.custom_label,
      })),
    };

    return sendSuccess(reply, payload);
  });

  // 2. Get public shop services
  app.get('/public/shops/:slug/services', async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const { services } = await getActiveShopAndPricing(slug);
    return sendSuccess(reply, { services });
  });

  // 3. Upload temporary customer document
  app.post('/public/shops/:slug/uploads', async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const { shop, availability } = await getActiveShopAndPricing(slug);

    if (!availability.available) {
      throw new AppError(409, 'SHOP_UNAVAILABLE', availability.reason ?? 'Shop is unavailable');
    }

    const file = await request.file();
    if (!file) {
      throw new AppError(400, 'FILE_REQUIRED', 'No file uploaded');
    }

    const baseName = path.basename(file.filename || 'document');
    const ext = path.extname(baseName).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIME_TYPES.has(file.mimetype)) {
      throw new AppError(
        400,
        'UNSUPPORTED_FILE_TYPE',
        'Only PDF, JPG, JPEG, and PNG files are supported'
      );
    }

    const buffer = await file.toBuffer();
    if (buffer.length === 0 || buffer.length > env.MAX_CUSTOMER_FILE_BYTES) {
      throw new AppError(
        400,
        'INVALID_FILE_SIZE',
        `File must be between 1 byte and ${Math.round(env.MAX_CUSTOMER_FILE_BYTES / (1024 * 1024))} MB`
      );
    }

    if (!hasValidMagicBytes(buffer, file.mimetype)) {
      throw new AppError(
        400,
        'INVALID_FILE_SIGNATURE',
        'File contents do not match the declared file type'
      );
    }

    let pageCount = 1;
    if (file.mimetype === 'application/pdf') {
      try {
        const pdfDoc = await PDFDocument.load(buffer, { ignoreEncryption: true });
        pageCount = Math.max(1, pdfDoc.getPageCount());
      } catch {
        throw new AppError(400, 'CORRUPT_PDF', 'Unable to read PDF page count. Ensure the PDF is valid.');
      }
    }

    const safeFilename = baseName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
    const storageKey = `${shop.id}/${crypto.randomUUID()}-${safeFilename}`;

    const { error: uploadErr } = await supabaseAdmin.storage
      .from('customer-temp-docs')
      .upload(storageKey, buffer, {
        contentType: file.mimetype,
        upsert: false,
      });

    if (uploadErr) {
      request.log.error({ err: uploadErr }, 'Customer temp storage upload failed');
      throw new AppError(500, 'UPLOAD_FAILED', 'Unable to store uploaded document');
    }

    const { data: fileRow, error: dbErr } = await supabaseAdmin
      .from('order_files')
      .insert({
        shop_id: shop.id,
        original_filename: safeFilename,
        mime_type: file.mimetype,
        file_size_bytes: buffer.length,
        page_count: pageCount,
        file_status: 'AVAILABLE',
        storage_bucket: 'customer-temp-docs',
        storage_key: storageKey,
      })
      .select('id, original_filename, mime_type, file_size_bytes, page_count, file_status, created_at')
      .single<PublicUploadedFile>();

    if (dbErr || !fileRow) {
      await supabaseAdmin.storage.from('customer-temp-docs').remove([storageKey]);
      throw new AppError(500, 'FILE_METADATA_FAILED', 'Unable to save uploaded file metadata');
    }

    return sendSuccess(reply, { file: fileRow }, 201);
  });

  // 4. Server-side quote calculation
  app.post('/public/orders/quote', async (request, reply) => {
    const body = orderQuoteSchema.parse(request.body);
    if (body.items.length > env.MAX_FILES_PER_ORDER) {
      throw new AppError(
        400,
        'MAX_FILES_EXCEEDED',
        `Maximum ${env.MAX_FILES_PER_ORDER} items allowed per order`
      );
    }

    const { shop, services, availability } = await getActiveShopAndPricing(body.shop_slug);
    if (!availability.available) {
      throw new AppError(409, 'SHOP_UNAVAILABLE', availability.reason ?? 'Shop is unavailable');
    }

    const fileIds = Array.from(new Set(body.items.map((i) => i.order_file_id)));
    const { data: files, error } = await supabaseAdmin
      .from('order_files')
      .select('id, shop_id, order_id, original_filename, page_count, file_status')
      .in('id', fileIds);

    if (error) {
      throw new AppError(500, 'FILE_LOOKUP_FAILED', 'Unable to verify uploaded files');
    }

    const filesById = new Map<string, ValidatedOrderFileRecord>(
      (files ?? []).map((f) => [String(f.id), f as ValidatedOrderFileRecord])
    );

    const quote = calculateServerOrderQuote(shop, services, filesById, body.items);
    return sendSuccess(reply, {
      items: quote.items,
      subtotal: quote.subtotal,
      minimum_order_charge: quote.minimum_order_charge,
      total_amount: quote.total_amount,
      currency: quote.currency,
    });
  });

  // 5. Create persistent customer order with pricing snapshot & secure tracking token
  app.post('/public/orders', async (request, reply) => {
    const body = createOrderSchema.parse(request.body);
    if (body.items.length > env.MAX_FILES_PER_ORDER) {
      throw new AppError(
        400,
        'MAX_FILES_EXCEEDED',
        `Maximum ${env.MAX_FILES_PER_ORDER} items allowed per order`
      );
    }

    const { shop, services, availability } = await getActiveShopAndPricing(body.shop_slug);
    if (!availability.available) {
      throw new AppError(409, 'SHOP_UNAVAILABLE', availability.reason ?? 'Shop is unavailable');
    }

    // Idempotency protection
    if (body.idempotency_key) {
      const { data: existingOrder } = await supabaseAdmin
        .from('orders')
        .select('*')
        .eq('shop_id', shop.id)
        .eq('idempotency_key', body.idempotency_key)
        .maybeSingle<Record<string, unknown>>();

      if (existingOrder) {
        throw new AppError(
          409,
          'DUPLICATE_ORDER_REQUEST',
          `Order ${String(existingOrder.order_number)} was already submitted`
        );
      }
    }

    const fileIds = Array.from(new Set(body.items.map((i) => i.order_file_id)));
    const { data: files, error: filesErr } = await supabaseAdmin
      .from('order_files')
      .select('id, shop_id, order_id, original_filename, page_count, file_status')
      .in('id', fileIds);

    if (filesErr) {
      throw new AppError(500, 'FILE_LOOKUP_FAILED', 'Unable to verify uploaded files');
    }

    const filesById = new Map<string, ValidatedOrderFileRecord>(
      (files ?? []).map((f) => [String(f.id), f as ValidatedOrderFileRecord])
    );

    const quote = calculateServerOrderQuote(shop, services, filesById, body.items);

    const initialOrderStatus =
      body.payment_method === 'ONLINE_PAYMENT' ? 'AWAITING_PAYMENT' : 'CREATED';
    const initialPaymentStatus =
      body.payment_method === 'ONLINE_PAYMENT' ? 'PENDING' : 'PAY_AT_SHOP';

    const { data: orderRow, error: orderErr } = await supabaseAdmin
      .from('orders')
      .insert({
        shop_id: shop.id,
        order_status: initialOrderStatus,
        payment_method: body.payment_method,
        payment_status: initialPaymentStatus,
        subtotal_amount: quote.subtotal,
        minimum_order_charge: quote.minimum_order_charge,
        total_amount: quote.total_amount,
        currency: 'INR',
        customer_note: body.customer_note ?? null,
        idempotency_key: body.idempotency_key ?? null,
      })
      .select('*')
      .single<Record<string, unknown>>();

    if (orderErr || !orderRow) {
      request.log.error({ err: orderErr }, 'Order creation failed');
      throw new AppError(500, 'ORDER_CREATE_FAILED', 'Unable to create print order');
    }

    const orderId = String(orderRow.id);

    try {
      const itemInserts = quote.items.map((q) => ({
        order_id: orderId,
        order_file_id: q.order_file_id,
        original_filename: q.original_filename,
        service_type: q.service_type,
        paper_size: q.paper_size,
        print_mode: q.print_mode,
        sidedness: q.sidedness,
        orientation: q.orientation,
        copies: q.copies,
        page_selection: q.page_selection,
        selected_page_count: q.selected_page_count,
        sheet_count: q.sheet_count,
        billable_quantity: q.billable_quantity,
        unit_price: q.unit_price,
        pricing_unit: q.pricing_unit,
        line_total: q.line_total,
        currency: 'INR',
      }));

      const { data: insertedItems, error: itemsErr } = await supabaseAdmin
        .from('order_items')
        .insert(itemInserts)
        .select('*');

      if (itemsErr || !insertedItems) {
        throw new Error('Failed to insert order items');
      }

      const snapshotInserts = insertedItems.map((oi: Record<string, unknown>, idx: number) => ({
        order_id: orderId,
        order_item_id: String(oi.id),
        shop_pricing_id: quote.matchedPricingIds.get(idx) ?? null,
        unit_price: oi.unit_price,
        pricing_unit: oi.pricing_unit,
        service_type: oi.service_type,
        paper_size: oi.paper_size,
        print_mode: oi.print_mode,
        sidedness: oi.sidedness,
        page_count: oi.selected_page_count,
        copies: oi.copies,
        billable_quantity: oi.billable_quantity,
        line_total: oi.line_total,
        total_order_amount: quote.total_amount,
        currency: 'INR',
      }));

      const { error: snapErr } = await supabaseAdmin
        .from('order_price_snapshots')
        .insert(snapshotInserts);
      if (snapErr) {
        throw new Error('Failed to insert pricing snapshots');
      }

      await supabaseAdmin
        .from('order_files')
        .update({ order_id: orderId })
        .in('id', fileIds);

      const rawToken = crypto.randomBytes(24).toString('base64url');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

      const { error: tokErr } = await supabaseAdmin.from('order_tracking_tokens').insert({
        order_id: orderId,
        token_hash: tokenHash,
      });
      if (tokErr) {
        throw new Error('Failed to create order tracking token');
      }

      wsHub.notifyUser(shop.owner_id, {
        type: 'ORDER_CREATED',
        shopId: shop.id,
        orderId,
        status: initialOrderStatus,
        timestamp: new Date().toISOString(),
      });

      const responsePayload: CreatedOrderResponse = {
        order_number: String(orderRow.order_number),
        order_status: initialOrderStatus,
        payment_method: body.payment_method,
        payment_status: initialPaymentStatus,
        total_amount: quote.total_amount,
        currency: 'INR',
        tracking_token: rawToken,
        tracking_url: `${env.PUBLIC_APP_URL.replace(/\/$/, '')}/track/${rawToken}`,
      };

      return sendSuccess(reply, responsePayload, 201);
    } catch (err) {
      // Roll back order row if items/snapshots/token failed
      await supabaseAdmin.from('orders').delete().eq('id', orderId);
      request.log.error({ err }, 'Rolled back order after partial failure');
      throw new AppError(500, 'ORDER_PERSIST_FAILED', 'Unable to finalize print order');
    }
  });

  // 6. Public order tracking via unguessable token (no document URLs exposed)
  app.get('/public/orders/track/:token', async (request, reply) => {
    const { token } = request.params as { token: string };
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    const { data: tokenRow, error: tokErr } = await supabaseAdmin
      .from('order_tracking_tokens')
      .select('order_id')
      .eq('token_hash', tokenHash)
      .maybeSingle<{ order_id: string }>();

    if (tokErr) {
      throw new AppError(500, 'TRACKING_LOOKUP_FAILED', 'Unable to look up order');
    }
    if (!tokenRow) {
      throw new AppError(404, 'TRACKING_NOT_FOUND', 'Order tracking link is invalid or expired');
    }

    const { data: order, error: orderErr } = await supabaseAdmin
      .from('orders')
      .select('*, shops!inner(shop_name, address, city, contact_number), order_items(*)')
      .eq('id', tokenRow.order_id)
      .single<Record<string, unknown>>();

    if (orderErr || !order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
    }

    const shopInfo = order.shops as Record<string, unknown>;
    const items = (order.order_items as Array<Record<string, unknown>>) ?? [];

    const payload: PublicOrderTracking = {
      order_number: String(order.order_number),
      order_status: order.order_status as PublicOrderTracking['order_status'],
      payment_method: order.payment_method as PublicOrderTracking['payment_method'],
      payment_status: order.payment_status as PublicOrderTracking['payment_status'],
      total_amount: Number(order.total_amount),
      currency: 'INR',
      customer_note: (order.customer_note as string | null) ?? null,
      created_at: String(order.created_at),
      updated_at: String(order.updated_at),
      shop: {
        shop_name: String(shopInfo.shop_name),
        address: String(shopInfo.address),
        city: String(shopInfo.city),
        contact_number: String(shopInfo.contact_number),
      },
      items: items.map((i) => ({
        id: String(i.id),
        original_filename: String(i.original_filename),
        service_type: i.service_type as PublicOrderTracking['items'][number]['service_type'],
        paper_size: i.paper_size as PublicOrderTracking['items'][number]['paper_size'],
        print_mode: i.print_mode as PublicOrderTracking['items'][number]['print_mode'],
        sidedness: i.sidedness as PublicOrderTracking['items'][number]['sidedness'],
        orientation: i.orientation as PublicOrderTracking['items'][number]['orientation'],
        copies: Number(i.copies),
        page_selection: String(i.page_selection),
        selected_page_count: Number(i.selected_page_count),
        billable_quantity: Number(i.billable_quantity),
        unit_price: Number(i.unit_price),
        pricing_unit: i.pricing_unit as PublicOrderTracking['items'][number]['pricing_unit'],
        line_total: Number(i.line_total),
      })),
    };

    return sendSuccess(reply, payload);
  });
}
