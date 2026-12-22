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
import { resolvePublicAppUrl } from '../lib/public-url';
import { AppError } from '../plugins/error-handler';
import { wsHub } from '../lib/websocket';
import {
  calculateServerOrderQuote,
  type ValidatedOrderFileRecord,
} from '../services/pricing-engine';

const ALLOWED_MIME_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const ALLOWED_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png']);
const MAX_IMAGE_DIMENSION = 16000;
const MAX_PENDING_UPLOADS_PER_SHOP_HOUR = 30;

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

function getImageDimensions(
  buffer: Buffer,
  mimeType: string
): { width: number; height: number } | null {
  if (mimeType === 'image/png' && buffer.length >= 24) {
    return {
      width: buffer.readUInt32BE(16),
      height: buffer.readUInt32BE(20),
    };
  }
  if (mimeType === 'image/jpeg' && buffer.length >= 4) {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) break;
      const marker = buffer[offset + 1];
      const len = buffer.readUInt16BE(offset + 2);
      // SOF0..SOF2 markers contain image dimensions
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        return {
          height: buffer.readUInt16BE(offset + 5),
          width: buffer.readUInt16BE(offset + 7),
        };
      }
      if (len < 2) break;
      offset += 2 + len;
    }
  }
  return null;
}

function checkShopAvailability(
  shop: Shop,
  hasActiveQr: boolean
): { available: boolean; reason: string | null } {
  if (shop.shop_status === 'SUSPENDED') {
    return { available: false, reason: 'This shop is currently suspended.' };
  }
  if (shop.shop_status !== 'ACTIVE') {
    return { available: false, reason: 'This shop is not active yet.' };
  }
  if (!hasActiveQr) {
    return {
      available: false,
      reason: 'This QR code has been deactivated. Please ask the shop for their latest QR.',
    };
  }
  if (!shop.is_accepting_orders) {
    return { available: false, reason: 'This shop is currently paused and not accepting orders.' };
  }

  const hours = shop.opening_hours;
  if (hours && Object.keys(hours).length > 0) {
    const nowIst = new Date(
      new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' })
    );
    const dayIndex = nowIst.getDay();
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

  const [qrRes, servicesRes] = await Promise.all([
    supabaseAdmin
      .from('shop_qr_codes')
      .select('id')
      .eq('shop_id', shop.id)
      .eq('is_active', true)
      .maybeSingle(),
    supabaseAdmin
      .from('shop_pricing')
      .select('*')
      .eq('shop_id', shop.id)
      .eq('is_active', true)
      .order('service_type', { ascending: true }),
  ]);

  const availability = checkShopAvailability(shop, Boolean(qrRes.data));

  return {
    shop,
    services: (servicesRes.data ?? []) as ShopPricing[],
    availability,
  };
}

export async function publicOrderingRoutes(app: FastifyInstance): Promise<void> {
  // 1. Get public shop details & availability (checks active QR)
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

  // 3. Upload temporary customer document (throttled, dimension-checked, encrypted-PDF-safe)
  app.post(
    '/public/shops/:slug/uploads',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const { slug } = request.params as { slug: string };
      const { shop, availability } = await getActiveShopAndPricing(slug);

      if (!availability.available) {
        throw new AppError(409, 'SHOP_UNAVAILABLE', availability.reason ?? 'Shop is unavailable');
      }

      // Per-shop pending unattached upload cap to prevent storage abuse
      const oneHourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
      const { count: pendingCount } = await supabaseAdmin
        .from('order_files')
        .select('id', { count: 'exact', head: true })
        .eq('shop_id', shop.id)
        .is('order_id', null)
        .eq('file_status', 'AVAILABLE')
        .gte('created_at', oneHourAgo);

      if ((pendingCount ?? 0) >= MAX_PENDING_UPLOADS_PER_SHOP_HOUR) {
        throw new AppError(
          429,
          'SHOP_UPLOAD_LIMIT',
          'Too many pending uploads for this shop. Please try again shortly.'
        );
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
          const pdfDoc = await PDFDocument.load(buffer, { ignoreEncryption: false });
          pageCount = Math.max(1, pdfDoc.getPageCount());
        } catch (err) {
          const msg = err instanceof Error ? err.message.toLowerCase() : '';
          if (msg.includes('encrypt') || msg.includes('password')) {
            throw new AppError(
              400,
              'ENCRYPTED_PDF_UNSUPPORTED',
              'Password-protected/encrypted PDFs cannot be processed. Please remove protection and re-upload.'
            );
          }
          throw new AppError(
            400,
            'CORRUPT_PDF',
            'Unable to read PDF page count. Ensure the PDF is valid.'
          );
        }
      } else {
        const dims = getImageDimensions(buffer, file.mimetype);
        if (
          !dims ||
          dims.width < 1 ||
          dims.height < 1 ||
          dims.width > MAX_IMAGE_DIMENSION ||
          dims.height > MAX_IMAGE_DIMENSION
        ) {
          throw new AppError(
            400,
            'INVALID_IMAGE_DIMENSIONS',
            `Image dimensions must be between 1x1 and ${MAX_IMAGE_DIMENSION}x${MAX_IMAGE_DIMENSION} pixels`
          );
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
    }
  );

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

  // 5. Atomic order creation via PostgreSQL RPC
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

    const rawToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const rpcPayload = {
      shop_id: shop.id,
      idempotency_key: body.idempotency_key ?? null,
      order_status: initialOrderStatus,
      payment_method: body.payment_method,
      payment_status: initialPaymentStatus,
      subtotal_amount: quote.subtotal,
      minimum_order_charge: quote.minimum_order_charge,
      total_amount: quote.total_amount,
      customer_note: body.customer_note ?? null,
      token_hash: tokenHash,
      items: quote.items.map((q, idx) => ({
        ...q,
        shop_pricing_id: quote.matchedPricingIds.get(idx) ?? null,
      })),
    };

    const { data: rpcResult, error: rpcErr } = await supabaseAdmin.rpc('create_order_atomic', {
      p_payload: rpcPayload,
    });

    if (rpcErr || !rpcResult) {
      const msg = rpcErr?.message ?? '';
      if (msg.includes('INVALID_ORDER_FILE')) {
        throw new AppError(400, 'INVALID_ORDER_FILE', 'Invalid file for this shop');
      }
      if (msg.includes('FILE_ALREADY_ORDERED')) {
        throw new AppError(409, 'FILE_ALREADY_ORDERED', 'File has already been ordered');
      }
      if (msg.includes('FILE_UNAVAILABLE')) {
        throw new AppError(400, 'FILE_UNAVAILABLE', 'One or more files are no longer available');
      }
      request.log.error({ err: rpcErr }, 'Atomic order RPC failed');
      throw new AppError(500, 'ORDER_CREATE_FAILED', 'Unable to create print order');
    }

    const result = rpcResult as {
      duplicate: boolean;
      id: string;
      order_number: string;
      order_status: CreatedOrderResponse['order_status'];
      payment_method: CreatedOrderResponse['payment_method'];
      payment_status: CreatedOrderResponse['payment_status'];
      total_amount: number;
    };

    if (result.duplicate) {
      throw new AppError(
        409,
        'DUPLICATE_ORDER_REQUEST',
        `Order ${result.order_number} was already submitted`
      );
    }

    wsHub.notifyUser(shop.owner_id, {
      type: 'ORDER_CREATED',
      shopId: shop.id,
      orderId: result.id,
      status: result.order_status,
      timestamp: new Date().toISOString(),
    });

    const responsePayload: CreatedOrderResponse = {
      order_number: result.order_number,
      order_status: result.order_status,
      payment_method: result.payment_method,
      payment_status: result.payment_status,
      total_amount: Number(result.total_amount),
      currency: 'INR',
      tracking_token: rawToken,
      tracking_url: `${resolvePublicAppUrl(request)}/track/${rawToken}`,
    };

    return sendSuccess(reply, responsePayload, 201);
  });

  // 6. Public order tracking via unguessable token (no document URLs or internal IDs exposed)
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

    const [orderRes, historyRes, receiptRes] = await Promise.all([
      supabaseAdmin
        .from('orders')
        .select('*, shops!inner(shop_name, address, city, contact_number), order_items(*)')
        .eq('id', tokenRow.order_id)
        .single<Record<string, unknown>>(),
      supabaseAdmin
        .from('order_status_history')
        .select('to_status, remarks, created_at')
        .eq('order_id', tokenRow.order_id)
        .order('created_at', { ascending: true }),
      supabaseAdmin
        .from('receipts')
        .select('receipt_number, issued_at, amount_paid, payment_method')
        .eq('order_id', tokenRow.order_id)
        .maybeSingle(),
    ]);

    if (orderRes.error || !orderRes.data) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
    }

    const order = orderRes.data;
    const shopInfo = order.shops as Record<string, unknown>;
    const items = (order.order_items as Array<Record<string, unknown>>) ?? [];

    const payload: PublicOrderTracking & {
      status_history?: Array<{ to_status: string; remarks: string | null; created_at: string }>;
      receipt?: { receipt_number: string; issued_at: string; amount_paid: number; payment_method: string } | null;
    } = {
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
      status_history: (historyRes.data ?? []) as Array<{
        to_status: string;
        remarks: string | null;
        created_at: string;
      }>,
      receipt: receiptRes.data
        ? {
            receipt_number: String(receiptRes.data.receipt_number),
            issued_at: String(receiptRes.data.issued_at),
            amount_paid: Number(receiptRes.data.amount_paid),
            payment_method: String(receiptRes.data.payment_method),
          }
        : null,
    };

    return sendSuccess(reply, payload);
  });
}
