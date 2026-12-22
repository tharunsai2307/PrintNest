import { z } from 'zod';

const defaultApiBase = import.meta.env.PROD ? '/api/v1' : 'http://localhost:4000/api/v1';

const webEnvSchema = z.object({
  VITE_API_BASE_URL: z
    .string()
    .refine((val) => val.startsWith('/') || /^https?:\/\//.test(val), {
      message: 'VITE_API_BASE_URL must be an absolute URL or relative path starting with /',
    })
    .default(defaultApiBase),
  VITE_SUPABASE_URL: z.string().url('VITE_SUPABASE_URL must be a valid URL'),
  VITE_SUPABASE_ANON_KEY: z.string().min(1, 'VITE_SUPABASE_ANON_KEY is required'),
});

const parsed = webEnvSchema.safeParse({
  VITE_API_BASE_URL: import.meta.env.VITE_API_BASE_URL || defaultApiBase,
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
  VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY,
});

export const webEnv = parsed.success
  ? parsed.data
  : {
      VITE_API_BASE_URL: defaultApiBase,
      VITE_SUPABASE_URL: '',
      VITE_SUPABASE_ANON_KEY: '',
    };

export const isWebEnvConfigured = parsed.success;
export const webEnvErrors = parsed.success ? [] : parsed.error.issues;
