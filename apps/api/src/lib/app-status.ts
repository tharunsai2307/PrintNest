import { supabaseAdmin } from './supabase';

let cachedPendingValue: 'PENDING_REVIEW' | 'PENDING' | null = null;

/**
 * Resolves whether the live database's application_status enum uses
 * 'PENDING_REVIEW' or Phase 1's 'PENDING', caching the result.
 */
export async function getPendingReviewDbStatus(): Promise<'PENDING_REVIEW' | 'PENDING'> {
  if (cachedPendingValue) return cachedPendingValue;

  const { error } = await supabaseAdmin
    .from('shop_applications')
    .select('id', { count: 'exact', head: true })
    .eq('application_status', 'PENDING_REVIEW');

  cachedPendingValue = error ? 'PENDING' : 'PENDING_REVIEW';
  return cachedPendingValue;
}

export function isPendingReviewStatus(status: string): boolean {
  return status === 'PENDING_REVIEW' || status === 'PENDING';
}
