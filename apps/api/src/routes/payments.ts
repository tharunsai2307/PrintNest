import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  confirmOfflinePaymentSchema,
  createOnlinePaymentSchema,
  verifyOnlinePaymentSchema,
  type PaymentRecord,
  type ReceiptRecord,
} from '@quickxerox/shared';
import { requireAuth, requireRole } from '../middleware/auth';
import { supabaseAdmin } from '../lib/supabase';
import { sendSuccess } from '../lib/response';
import { AppError } from '../plugins/error-handler';
import { paymentProvider } from '../services/payment-provider';
import { getOwnerShopOrThrow } from './owner-operations';

export async function paymentRoutes(app: FastifyInstance): Promise<void> {
  const ownerGuard = [requireAuth, requireRole('SHOP_OWNER')];

  // 1. Public payment provider availability check (never simulates success)
  app.get('/public/payments/config', async (_request, reply) => {
    return sendSuccess(reply, {
      online_payment_available: paymentProvider.isConfigured(),
      provider: paymentProvider.isConfigured() ? paymentProvider.name : null,
      note: paymentProvider.isConfigured()
        ? 'Online payments enabled via configured provider.'
        : 'Online payment provider is not configured. Use Pay at Shop.',
    });
  });

  // 2. Create server-side online payment order (Razorpay)
  app.post('/public/orders/:orderNumber/payments/create', async (request, reply) => {
    if (!paymentProvider.isConfigured()) {
      throw new AppError(
        503,
        'ONLINE_PAYMENT_UNAVAILABLE',
        'Online payment gateway is not configured on this server. Please choose Pay at Shop.'
      );
    }

    const { orderNumber } = request.params as { orderNumber: string };
    const { tracking_token } = createOnlinePaymentSchema.parse(request.body);
    const tokenHash = crypto.createHash('sha256').update(tracking_token).digest('hex');

    const { data: tok } = await supabaseAdmin
      .from('order_tracking_tokens')
      .select('order_id')
      .eq('token_hash', tokenHash)
      .maybeSingle<{ order_id: string }>();

    if (!tok) {
      throw new AppError(403, 'INVALID_TRACKING_TOKEN', 'Invalid tracking token for order');
    }

    const { data: order } = await supabaseAdmin
      .from('orders')
      .select('*')
      .eq('id', tok.order_id)
      .eq('order_number', orderNumber)
      .maybeSingle<Record<string, unknown>>();

    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
    }
    if (order.payment_status === 'PAID') {
      throw new AppError(409, 'ALREADY_PAID', 'Order is already paid');
    }

    const amountPaise = Math.round(Number(order.total_amount) * 100);
    const providerOrder = await paymentProvider.createOrder({
      amountPaise,
      receipt: String(order.order_number),
      notes: {
        order_id: String(order.id),
        shop_id: String(order.shop_id),
      },
    });

    const { data: paymentRow, error: payErr } = await supabaseAdmin
      .from('payments')
      .insert({
        shop_id: order.shop_id,
        order_id: order.id,
        provider: 'RAZORPAY',
        method: 'ONLINE_PAYMENT',
        amount: order.total_amount,
        currency: 'INR',
        status: 'PENDING',
        provider_order_id: providerOrder.providerOrderId,
      })
      .select('*')
      .single<PaymentRecord>();

    if (payErr || !paymentRow) {
      throw new AppError(500, 'PAYMENT_INIT_FAILED', 'Unable to initialize payment record');
    }

    await supabaseAdmin.from('payment_attempts').insert({
      payment_id: paymentRow.id,
      order_id: order.id,
      shop_id: order.shop_id,
      provider: 'RAZORPAY',
      status: 'PENDING',
      provider_order_id: providerOrder.providerOrderId,
    });

    return sendSuccess(reply, {
      payment_id: paymentRow.id,
      provider_order_id: providerOrder.providerOrderId,
      amount_paise: providerOrder.amountPaise,
      currency: 'INR',
      key_id: providerOrder.keyId,
    });
  });

  // 3. Server-side signature verification for online payment
  app.post('/public/orders/:orderNumber/payments/verify', async (request, reply) => {
    if (!paymentProvider.isConfigured()) {
      throw new AppError(503, 'ONLINE_PAYMENT_UNAVAILABLE', 'Online payment is not configured');
    }

    const { orderNumber } = request.params as { orderNumber: string };
    const body = verifyOnlinePaymentSchema.parse(request.body);
    const tokenHash = crypto.createHash('sha256').update(body.tracking_token).digest('hex');

    const { data: tok } = await supabaseAdmin
      .from('order_tracking_tokens')
      .select('order_id')
      .eq('token_hash', tokenHash)
      .maybeSingle<{ order_id: string }>();

    if (!tok) {
      throw new AppError(403, 'INVALID_TRACKING_TOKEN', 'Invalid tracking token');
    }

    const isValid = paymentProvider.verifyPaymentSignature({
      orderId: body.razorpay_order_id,
      paymentId: body.razorpay_payment_id,
      signature: body.razorpay_signature,
    });

    if (!isValid) {
      throw new AppError(400, 'INVALID_PAYMENT_SIGNATURE', 'Payment signature verification failed');
    }

    const { data: payment } = await supabaseAdmin
      .from('payments')
      .select('*')
      .eq('order_id', tok.order_id)
      .eq('provider_order_id', body.razorpay_order_id)
      .maybeSingle<PaymentRecord>();

    if (!payment) {
      throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment record not found');
    }

    if (payment.status === 'PAID') {
      return sendSuccess(reply, { verified: true, payment_status: 'PAID' });
    }

    const now = new Date().toISOString();
    await supabaseAdmin
      .from('payments')
      .update({
        status: 'PAID',
        provider_payment_id: body.razorpay_payment_id,
        reference_number: body.razorpay_payment_id,
        confirmed_at: now,
      })
      .eq('id', payment.id);

    await supabaseAdmin.from('payment_attempts').insert({
      payment_id: payment.id,
      order_id: tok.order_id,
      shop_id: payment.shop_id,
      provider: 'RAZORPAY',
      status: 'PAID',
      provider_order_id: body.razorpay_order_id,
      provider_payment_id: body.razorpay_payment_id,
    });

    await supabaseAdmin
      .from('orders')
      .update({ payment_status: 'PAID' })
      .eq('id', tok.order_id)
      .eq('order_number', orderNumber);

    await supabaseAdmin.from('receipts').insert({
      shop_id: payment.shop_id,
      order_id: tok.order_id,
      payment_id: payment.id,
      amount_paid: payment.amount,
      currency: 'INR',
      payment_method: 'ONLINE_PAYMENT',
      payment_reference: body.razorpay_payment_id,
      issued_at: now,
    });

    return sendSuccess(reply, { verified: true, payment_status: 'PAID' });
  });

  // 4. Idempotent Razorpay Webhook with raw-body HMAC verification
  app.register(async (webhookScope) => {
    webhookScope.addContentTypeParser(
      'application/json',
      { parseAs: 'string' },
      (_req, body, done) => {
        done(null, body);
      }
    );

    webhookScope.post('/webhooks/razorpay', async (request, reply) => {
      if (!paymentProvider.isConfigured()) {
        throw new AppError(503, 'WEBHOOK_UNAVAILABLE', 'Payment provider not configured');
      }

      const rawBody = typeof request.body === 'string' ? request.body : '';
      const signature = String(request.headers['x-razorpay-signature'] ?? '');

      if (!paymentProvider.verifyWebhookSignature(rawBody, signature)) {
        throw new AppError(400, 'INVALID_WEBHOOK_SIGNATURE', 'Invalid webhook signature');
      }

      const event = JSON.parse(rawBody) as {
        event: string;
        payload?: { payment?: { entity?: { id: string; order_id: string; amount: number } } };
      };
      const eventId = String(request.headers['x-razorpay-event-id'] ?? `${event.event}:${event.payload?.payment?.entity?.id ?? ''}`);

      const { error: dupErr } = await supabaseAdmin.from('payment_webhook_events').insert({
        provider: 'RAZORPAY',
        event_id: eventId,
        event_type: event.event,
      });

      if (dupErr?.code === '23505') {
        return sendSuccess(reply, { received: true, duplicate: true });
      }

      if (event.event === 'payment.captured' && event.payload?.payment?.entity) {
        const entity = event.payload.payment.entity;
        const { data: payment } = await supabaseAdmin
          .from('payments')
          .select('*')
          .eq('provider_order_id', entity.order_id)
          .maybeSingle<PaymentRecord>();

        if (payment && payment.status !== 'PAID') {
          const expectedPaise = Math.round(Number(payment.amount) * 100);
          if (entity.amount === expectedPaise) {
            const now = new Date().toISOString();
            await supabaseAdmin
              .from('payments')
              .update({
                status: 'PAID',
                provider_payment_id: entity.id,
                reference_number: entity.id,
                confirmed_at: now,
              })
              .eq('id', payment.id);

            await supabaseAdmin
              .from('orders')
              .update({ payment_status: 'PAID' })
              .eq('id', payment.order_id);

            await supabaseAdmin
              .from('receipts')
              .upsert(
                {
                  shop_id: payment.shop_id,
                  order_id: payment.order_id,
                  payment_id: payment.id,
                  amount_paid: payment.amount,
                  currency: 'INR',
                  payment_method: 'ONLINE_PAYMENT',
                  payment_reference: entity.id,
                  issued_at: now,
                },
                { onConflict: 'order_id' }
              );
          }
        }
      }

      return sendSuccess(reply, { received: true });
    });
  });

  // 5. Owner Pay-at-Shop Explicit Confirmation + Receipt Issuance
  app.post(
    '/owner/orders/:id/confirm-payment',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const shop = await getOwnerShopOrThrow(request.authUser!.id);
      const { id } = request.params as { id: string };
      const body = confirmOfflinePaymentSchema.parse(request.body);

      const { data: order } = await supabaseAdmin
        .from('orders')
        .select('*')
        .eq('id', id)
        .eq('shop_id', shop.id)
        .maybeSingle<Record<string, unknown>>();

      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
      }
      if (order.payment_status === 'PAID') {
        throw new AppError(409, 'ALREADY_PAID', 'Payment has already been confirmed for this order');
      }
      if (order.order_status === 'CANCELLED' || order.order_status === 'EXPIRED') {
        throw new AppError(409, 'ORDER_NOT_PAYABLE', 'Cannot confirm payment for a cancelled/expired order');
      }

      const now = new Date().toISOString();
      const refNum =
        body.reference_number?.trim() ||
        `OFF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

      const { data: payment, error: payErr } = await supabaseAdmin
        .from('payments')
        .insert({
          shop_id: shop.id,
          order_id: id,
          provider: 'OFFLINE',
          method: body.method,
          amount: order.total_amount,
          currency: 'INR',
          status: 'PAID',
          reference_number: refNum,
          confirmed_by: request.authUser!.id,
          confirmed_at: now,
          notes: body.notes ?? null,
        })
        .select('*')
        .single<PaymentRecord>();

      if (payErr || !payment) {
        throw new AppError(409, 'PAYMENT_CONFIRM_FAILED', 'Payment already recorded or failed');
      }

      await supabaseAdmin
        .from('orders')
        .update({ payment_status: 'PAID' })
        .eq('id', id)
        .eq('shop_id', shop.id);

      const { data: receipt, error: recErr } = await supabaseAdmin
        .from('receipts')
        .insert({
          shop_id: shop.id,
          order_id: id,
          payment_id: payment.id,
          amount_paid: payment.amount,
          currency: 'INR',
          payment_method: body.method,
          payment_reference: refNum,
          issued_at: now,
        })
        .select('*')
        .single<ReceiptRecord>();

      if (recErr) {
        request.log.error({ err: recErr }, 'Receipt creation failed');
      }

      return sendSuccess(reply, { payment, receipt: receipt ?? null }, 201);
    }
  );

  // 6. Owner Payment History
  app.get('/owner/payments', { preHandler: ownerGuard }, async (request, reply) => {
    const shop = await getOwnerShopOrThrow(request.authUser!.id);
    const { method, status, date } = request.query as Record<string, string | undefined>;

    let query = supabaseAdmin
      .from('payments')
      .select('*, orders!inner(order_number), receipts(id, receipt_number)')
      .eq('shop_id', shop.id)
      .order('created_at', { ascending: false })
      .limit(100);

    if (method && method !== 'ALL') query = query.eq('method', method);
    if (status && status !== 'ALL') query = query.eq('status', status);
    if (date?.trim()) {
      query = query
        .gte('created_at', `${date.trim()}T00:00:00.000Z`)
        .lte('created_at', `${date.trim()}T23:59:59.999Z`);
    }

    const { data, error } = await query;
    if (error) {
      throw new AppError(500, 'PAYMENTS_FETCH_FAILED', 'Unable to load payment history');
    }

    const payments = (data ?? []).map((row: Record<string, unknown>) => {
      const ord = row.orders as { order_number?: string } | undefined;
      const rec = Array.isArray(row.receipts) ? row.receipts[0] : row.receipts;
      return {
        ...row,
        order_number: ord?.order_number ?? '',
        receipt: rec ?? null,
      };
    });

    return sendSuccess(reply, { payments });
  });

  // 7. Owner Receipt Detail
  app.get('/owner/receipts/:id', { preHandler: ownerGuard }, async (request, reply) => {
    const shop = await getOwnerShopOrThrow(request.authUser!.id);
    const { id } = request.params as { id: string };

    const { data: receipt } = await supabaseAdmin
      .from('receipts')
      .select('*, orders!inner(order_number)')
      .eq('id', id)
      .eq('shop_id', shop.id)
      .maybeSingle<Record<string, unknown>>();

    if (!receipt) {
      throw new AppError(404, 'RECEIPT_NOT_FOUND', 'Receipt not found');
    }

    const ord = receipt.orders as { order_number?: string } | undefined;
    return sendSuccess(reply, {
      receipt: {
        ...receipt,
        order_number: ord?.order_number ?? '',
        shop_name: shop.shop_name,
        shop_address: shop.address,
        shop_city: shop.city,
        shop_contact: shop.contact_number,
      },
    });
  });
}
