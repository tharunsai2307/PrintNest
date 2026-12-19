import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isWebEnvConfigured, webEnv } from './env';

export const supabase: SupabaseClient | null = isWebEnvConfigured
  ? createClient(webEnv.VITE_SUPABASE_URL, webEnv.VITE_SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
