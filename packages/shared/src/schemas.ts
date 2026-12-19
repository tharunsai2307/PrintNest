import { z } from 'zod';
import {
  DAYS_OF_WEEK,
  DOCUMENT_TYPES,
  ORIENTATIONS,
  PAPER_SIZES,
  PRICING_UNITS,
  PRINT_MODES,
  SERVICE_TYPES,
  SIDEDNESS_OPTIONS,
} from './types';

export const signInSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export type SignInInput = z.infer<typeof signInSchema>;

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
});

export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const registerOwnerSchema = z
  .object({
    full_name: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120),
    email: z.string().trim().email('Please enter a valid email address'),
    phone: z
      .string()
      .trim()
      .regex(/^(?:\+91)?[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number'),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
      .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
      .regex(/[0-9]/, 'Password must contain at least one number'),
    confirm_password: z.string(),
    terms_accepted: z.literal(true, {
      errorMap: () => ({ message: 'You must accept the terms and conditions' }),
    }),
  })
  .refine((data) => data.password === data.confirm_password, {
    message: 'Passwords do not match',
    path: ['confirm_password'],
  });

export type RegisterOwnerInput = z.infer<typeof registerOwnerSchema>;

export const dayHoursSchema = z.object({
  open: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM format'),
  close: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM format'),
  closed: z.boolean(),
});

export const openingHoursSchema = z.record(z.string(), dayHoursSchema);

export const shopInfoDraftSchema = z.object({
  shop_name: z.string().trim().max(150).optional().nullable(),
  description: z.string().trim().max(1000).optional().nullable(),
  contact_number: z.string().trim().max(20).optional().nullable(),
  email: z.string().trim().max(200).optional().nullable(),
  address: z.string().trim().max(400).optional().nullable(),
  city: z.string().trim().max(100).optional().nullable(),
  state: z.string().trim().max(100).optional().nullable(),
  pincode: z.string().trim().max(10).optional().nullable(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  opening_hours: openingHoursSchema.optional(),
});

export const shopInfoSchema = z.object({
  shop_name: z.string().trim().min(2, 'Shop name is required').max(150),
  description: z.string().trim().max(1000).optional().nullable(),
  contact_number: z
    .string()
    .trim()
    .regex(/^(?:\+91)?[6-9]\d{9}$/, 'Enter a valid 10-digit contact number'),
  email: z
    .string()
    .trim()
    .email('Enter a valid shop email')
    .optional()
    .nullable()
    .or(z.literal('')),
  address: z.string().trim().min(5, 'Full address is required').max(400),
  city: z.string().trim().min(2, 'City is required').max(100),
  state: z.string().trim().min(2, 'State is required').max(100),
  pincode: z.string().trim().regex(/^\d{6}$/, 'PIN code must be 6 digits'),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  opening_hours: openingHoursSchema.optional(),
});

export type ShopInfoInput = z.infer<typeof shopInfoSchema>;

export const pricingEntrySchema = z.object({
  service_type: z.enum(SERVICE_TYPES),
  paper_size: z.enum(PAPER_SIZES),
  print_mode: z.enum(PRINT_MODES),
  sidedness: z.enum(SIDEDNESS_OPTIONS),
  price_per_page: z.coerce
    .number()
    .min(0, 'Price must be non-negative')
    .max(10000, 'Price is too high'),
  pricing_unit: z.enum(PRICING_UNITS).default('PER_PAGE'),
  custom_label: z.string().trim().max(100).optional().nullable(),
  is_active: z.boolean().default(true),
});

export type PricingEntryInput = z.infer<typeof pricingEntrySchema>;

export const paymentInfoSchema = z.object({
  upi_id: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9]{2,}$/, 'Enter a valid UPI ID (e.g. shop@upi)'),
  payee_name: z.string().trim().min(2, 'Payee name is required').max(120),
  upi_qr_document_id: z.string().uuid().optional().nullable(),
  account_holder_name: z.string().trim().min(2, 'Account holder name is required').max(120),
  bank_name: z.string().trim().min(2, 'Bank name is required').max(120),
  account_number: z
    .string()
    .trim()
    .regex(/^\d{9,18}$/, 'Account number must be 9 to 18 digits'),
  ifsc_code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a valid 11-character IFSC code'),
});

export type PaymentInfoInput = z.infer<typeof paymentInfoSchema>;

export const applicationPatchSchema = z.object({
  shop: shopInfoDraftSchema.optional(),
  pricing: z.array(pricingEntrySchema).optional(),
  payment: paymentInfoSchema.partial().optional(),
});

export type ApplicationPatchInput = z.infer<typeof applicationPatchSchema>;

export const documentUploadMetaSchema = z.object({
  document_type: z.enum(DOCUMENT_TYPES),
});

export const adminApproveSchema = z.object({
  remarks: z.string().trim().max(1000).optional(),
});

export const adminRemarksRequiredSchema = z.object({
  remarks: z
    .string()
    .trim()
    .min(5, 'Please provide clear remarks (at least 5 characters)')
    .max(1000),
});

// ---------------------------------------------------------------------------
// Phase 3: Customer Print Preferences, Quote & Order Creation Schemas
// ---------------------------------------------------------------------------
export const printPreferenceItemSchema = z.object({
  order_file_id: z.string().uuid('Invalid uploaded file ID'),
  service_type: z.enum(SERVICE_TYPES).default('PRINTING'),
  paper_size: z.enum(PAPER_SIZES).default('A4'),
  print_mode: z.enum(PRINT_MODES).default('BLACK_AND_WHITE'),
  sidedness: z.enum(SIDEDNESS_OPTIONS).default('SINGLE_SIDED'),
  orientation: z.enum(ORIENTATIONS).default('PORTRAIT'),
  copies: z.coerce.number().int().min(1, 'At least 1 copy').max(500, 'Max 500 copies per item'),
  page_selection: z.string().trim().max(100).default('ALL'),
});

export type PrintPreferenceItemInput = z.infer<typeof printPreferenceItemSchema>;

export const orderQuoteSchema = z.object({
  shop_slug: z.string().trim().min(1),
  items: z.array(printPreferenceItemSchema).min(1, 'Add at least one document').max(20),
});

export type OrderQuoteInput = z.infer<typeof orderQuoteSchema>;

export const createOrderSchema = z.object({
  shop_slug: z.string().trim().min(1),
  items: z.array(printPreferenceItemSchema).min(1, 'Add at least one document').max(20),
  payment_method: z.enum(['ONLINE_PAYMENT', 'PAY_AT_SHOP']),
  customer_note: z.string().trim().max(300).optional(),
  idempotency_key: z.string().trim().min(8).max(120).optional(),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const adminShopActionSchema = z.object({
  remarks: z.string().trim().max(1000).optional(),
});

// ---------------------------------------------------------------------------
// Phase 4: Pricing, Orders, Payments & Print Agent Schemas
// ---------------------------------------------------------------------------
export const shopSettingsUpdateSchema = z.object({
  minimum_order_charge: z.coerce.number().min(0).max(5000).optional(),
  is_accepting_orders: z.boolean().optional(),
  contact_number: z
    .string()
    .trim()
    .regex(/^(?:\+91)?[6-9]\d{9}$/, 'Enter a valid 10-digit contact number')
    .optional(),
  opening_hours: openingHoursSchema.optional(),
});

export const orderTransitionSchema = z.object({
  to_status: z.enum([
    'CONFIRMED',
    'PRINTING',
    'SUBMITTED_TO_PRINTER',
    'READY_FOR_PICKUP',
    'COMPLETED',
    'CANCELLED',
  ]),
  remarks: z.string().trim().max(500).optional(),
});

export const confirmOfflinePaymentSchema = z.object({
  method: z.enum(['CASH', 'UPI_OFFLINE', 'CARD_OFFLINE']),
  reference_number: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(500).optional(),
});

export const registerPrintAgentSchema = z.object({
  agent_name: z.string().trim().min(2, 'Agent name is required').max(80),
  machine_name: z.string().trim().max(120).optional(),
});

export const agentHeartbeatSchema = z.object({
  machine_name: z.string().trim().max(120).optional(),
  printers: z.array(z.string().trim().max(200)).max(50).default([]),
});

export const agentJobStatusSchema = z.object({
  status: z.enum(['AGENT_RECEIVED', 'SUBMITTED_TO_SPOOLER', 'FAILED']),
  printer_name: z.string().trim().max(200).optional(),
  spooler_job_id: z.string().trim().max(120).optional(),
  error_message: z.string().trim().max(500).optional(),
});

export const createOnlinePaymentSchema = z.object({
  tracking_token: z.string().trim().min(10),
});

export const verifyOnlinePaymentSchema = z.object({
  tracking_token: z.string().trim().min(10),
  razorpay_order_id: z.string().trim().min(1),
  razorpay_payment_id: z.string().trim().min(1),
  razorpay_signature: z.string().trim().min(1),
});
