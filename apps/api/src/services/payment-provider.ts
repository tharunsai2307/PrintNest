import crypto from 'node:crypto';
import { env } from '../config/env';

export interface ProviderOrderResult {
  providerOrderId: string;
  amountPaise: number;
  currency: 'INR';
  keyId: string;
}

export interface ProviderPaymentDetails {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
  captured: boolean;
}

export interface PaymentProvider {
  readonly name: 'RAZORPAY';
  isConfigured(): boolean;
  createOrder(params: {
    amountPaise: number;
    receipt: string;
    notes?: Record<string, string>;
  }): Promise<ProviderOrderResult>;
  fetchPayment(paymentId: string): Promise<ProviderPaymentDetails>;
  verifyPaymentSignature(params: {
    orderId: string;
    paymentId: string;
    signature: string;
  }): boolean;
  verifyWebhookSignature(rawBody: string, signature: string): boolean;
}

class RazorpayProvider implements PaymentProvider {
  public readonly name = 'RAZORPAY' as const;

  isConfigured(): boolean {
    return Boolean(
      env.RAZORPAY_KEY_ID &&
        env.RAZORPAY_KEY_SECRET &&
        env.RAZORPAY_KEY_ID.startsWith('rzp_')
    );
  }

  private getBasicAuthHeader(): string {
    return Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64');
  }

  async createOrder(params: {
    amountPaise: number;
    receipt: string;
    notes?: Record<string, string>;
  }): Promise<ProviderOrderResult> {
    if (!this.isConfigured() || !env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
      throw new Error('Online payment provider is not configured');
    }

    const response = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${this.getBasicAuthHeader()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: params.amountPaise,
        currency: 'INR',
        receipt: params.receipt,
        notes: params.notes ?? {},
      }),
    });

    if (!response.ok) {
      throw new Error(`Payment provider order creation failed (${response.status})`);
    }

    const data = (await response.json()) as { id: string; amount: number };
    return {
      providerOrderId: data.id,
      amountPaise: data.amount,
      currency: 'INR',
      keyId: env.RAZORPAY_KEY_ID,
    };
  }

  async fetchPayment(paymentId: string): Promise<ProviderPaymentDetails> {
    if (!this.isConfigured()) {
      throw new Error('Online payment provider is not configured');
    }

    const response = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Basic ${this.getBasicAuthHeader()}`,
        },
      }
    );

    if (!response.ok) {
      throw new Error(`Failed to fetch payment details from provider (${response.status})`);
    }

    return (await response.json()) as ProviderPaymentDetails;
  }

  verifyPaymentSignature(params: {
    orderId: string;
    paymentId: string;
    signature: string;
  }): boolean {
    if (!env.RAZORPAY_KEY_SECRET) return false;
    const expected = crypto
      .createHmac('sha256', env.RAZORPAY_KEY_SECRET)
      .update(`${params.orderId}|${params.paymentId}`)
      .digest('hex');
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(params.signature, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  verifyWebhookSignature(rawBody: string, signature: string): boolean {
    if (!env.RAZORPAY_WEBHOOK_SECRET || !signature) return false;
    const expected = crypto
      .createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET)
      .update(rawBody)
      .digest('hex');
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(signature, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
}

export const paymentProvider: PaymentProvider = new RazorpayProvider();
