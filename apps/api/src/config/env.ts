import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  HOST: z.string().default('0.0.0.0'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  SUPABASE_URL: z.string().url('SUPABASE_URL must be a valid URL'),
  SUPABASE_ANON_KEY: z.string().min(1, 'SUPABASE_ANON_KEY is required'),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1, 'SUPABASE_SERVICE_ROLE_KEY is required'),
  SUPABASE_JWKS_URL: z.string().url().optional(),
  REDIS_URL: z.string().optional(),
  RATE_LIMIT_MAX: z.coerce.number().int().min(10).default(120),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60000),
  PAYMENT_ENCRYPTION_KEY: z.string().optional(),
  PUBLIC_APP_URL: z.string().url().default('http://localhost:5173'),
  MAX_CUSTOMER_FILE_BYTES: z.coerce.number().int().min(1048576).default(26214400),
  MAX_FILES_PER_ORDER: z.coerce.number().int().min(1).max(50).default(10),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  CLEANUP_INTERVAL_MS: z.coerce.number().int().min(5000).default(60000),
  UNATTACHED_UPLOAD_TTL_MINUTES: z.coerce.number().int().min(10).default(120),
  ABANDONED_ORDER_TTL_HOURS: z.coerce.number().int().min(1).default(24),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const formatted = parsed.error.issues
    .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
    .join('\n');
  console.error(`Invalid environment configuration:\n${formatted}`);
  process.exit(1);
}

if (
  parsed.data.NODE_ENV === 'production' &&
  (!parsed.data.PAYMENT_ENCRYPTION_KEY || parsed.data.PAYMENT_ENCRYPTION_KEY.length < 32)
) {
  console.error('PAYMENT_ENCRYPTION_KEY (min 32 chars) is required in production');
  process.exit(1);
}

if (
  parsed.data.NODE_ENV === 'production' &&
  parsed.data.CORS_ORIGIN.includes('*')
) {
  console.error('CORS_ORIGIN cannot contain wildcard "*" in production');
  process.exit(1);
}

export const env = parsed.data;
