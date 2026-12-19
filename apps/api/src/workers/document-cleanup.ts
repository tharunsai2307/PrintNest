import { env } from '../config/env';
import { supabaseAdmin } from '../lib/supabase';

export interface CleanupWorkerStatus {
  enabled: boolean;
  isRunning: boolean;
  intervalMs: number;
  lastRunAt: string | null;
  lastRunError: string | null;
  totalDeletedCount: number;
}

class DocumentCleanupWorker {
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;
  private lastRunAt: string | null = null;
  private lastRunError: string | null = null;
  private totalDeletedCount = 0;

  getStatus(): CleanupWorkerStatus {
    return {
      enabled: this.timer !== null,
      isRunning: this.isRunning,
      intervalMs: env.CLEANUP_INTERVAL_MS,
      lastRunAt: this.lastRunAt,
      lastRunError: this.lastRunError,
      totalDeletedCount: this.totalDeletedCount,
    };
  }

  start(logger?: { info: (msg: string) => void; warn: (msg: string) => void }): void {
    if (this.timer) return;
    logger?.info(
      `Starting Zero-Persistent-Document cleanup worker (interval: ${env.CLEANUP_INTERVAL_MS}ms)`
    );
    this.timer = setInterval(() => {
      void this.runOnce(logger);
    }, env.CLEANUP_INTERVAL_MS);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async runOnce(logger?: { info: (msg: string) => void; warn: (msg: string) => void }): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    this.lastRunAt = new Date().toISOString();

    try {
      await this.expireUnattachedUploads();
      await this.expireAbandonedOrders();
      await this.deletePendingDocuments();
      this.lastRunError = null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cleanup cycle failed';
      this.lastRunError = msg;
      logger?.warn(`Document cleanup worker error: ${msg}`);
    } finally {
      this.isRunning = false;
    }
  }

  private async expireUnattachedUploads(): Promise<void> {
    const cutoff = new Date(
      Date.now() - env.UNATTACHED_UPLOAD_TTL_MINUTES * 60 * 1000
    ).toISOString();

    await supabaseAdmin
      .from('order_files')
      .update({
        file_status: 'DELETE_PENDING',
        deletion_requested_at: new Date().toISOString(),
      })
      .is('order_id', null)
      .in('file_status', ['AVAILABLE', 'UPLOADING', 'UPLOAD_FAILED'])
      .lt('created_at', cutoff);
  }

  private async expireAbandonedOrders(): Promise<void> {
    const cutoff = new Date(
      Date.now() - env.ABANDONED_ORDER_TTL_HOURS * 3600 * 1000
    ).toISOString();

    const { data: abandoned } = await supabaseAdmin
      .from('orders')
      .select('id, shop_id, order_status')
      .in('order_status', ['AWAITING_PAYMENT', 'CREATED'])
      .in('payment_status', ['PENDING', 'PAY_AT_SHOP'])
      .lt('created_at', cutoff)
      .limit(50);

    if (!abandoned || abandoned.length === 0) return;

    const now = new Date().toISOString();
    for (const ord of abandoned as Array<{ id: string; shop_id: string; order_status: string }>) {
      await supabaseAdmin
        .from('orders')
        .update({ order_status: 'EXPIRED' })
        .eq('id', ord.id)
        .in('order_status', ['AWAITING_PAYMENT', 'CREATED']);

      await supabaseAdmin.from('order_status_history').insert({
        order_id: ord.id,
        shop_id: ord.shop_id,
        actor_type: 'PAYMENT_SYSTEM',
        from_status: ord.order_status,
        to_status: 'EXPIRED',
        remarks: 'Order expired due to inactivity retention policy',
      });

      await supabaseAdmin
        .from('order_files')
        .update({
          file_status: 'DELETE_PENDING',
          deletion_requested_at: now,
        })
        .eq('order_id', ord.id)
        .eq('file_status', 'AVAILABLE');
    }
  }

  private async deletePendingDocuments(): Promise<void> {
    const nowIso = new Date().toISOString();
    const { data: pendingFiles } = await supabaseAdmin
      .from('order_files')
      .select('id, order_id, storage_bucket, storage_key, cleanup_attempts')
      .eq('file_status', 'DELETE_PENDING')
      .or(`cleanup_next_retry_at.is.null,cleanup_next_retry_at.lte.${nowIso}`)
      .limit(50);

    if (!pendingFiles || pendingFiles.length === 0) return;

    for (const file of pendingFiles as Array<{
      id: string;
      order_id: string | null;
      storage_bucket: string;
      storage_key: string;
      cleanup_attempts: number;
    }>) {
      // Safety check: never delete files belonging to active/incomplete orders
      if (file.order_id) {
        const { data: ord } = await supabaseAdmin
          .from('orders')
          .select('order_status')
          .eq('id', file.order_id)
          .maybeSingle<{ order_status: string }>();

        if (
          ord &&
          ord.order_status !== 'COMPLETED' &&
          ord.order_status !== 'CANCELLED' &&
          ord.order_status !== 'EXPIRED'
        ) {
          continue;
        }
      }

      const { error: removeErr } = await supabaseAdmin.storage
        .from(file.storage_bucket)
        .remove([file.storage_key]);

      const isAlreadyGone =
        removeErr?.message?.toLowerCase().includes('not found') ?? false;

      if (!removeErr || isAlreadyGone) {
        await supabaseAdmin
          .from('order_files')
          .update({
            file_status: 'DELETED',
            deleted_at: new Date().toISOString(),
            cleanup_last_error: null,
          })
          .eq('id', file.id);
        this.totalDeletedCount++;
      } else {
        const attempts = (file.cleanup_attempts ?? 0) + 1;
        const backoffSeconds = Math.min(3600, Math.pow(2, attempts) * 30);
        const nextRetry = new Date(Date.now() + backoffSeconds * 1000).toISOString();

        await supabaseAdmin
          .from('order_files')
          .update({
            cleanup_attempts: attempts,
            cleanup_last_error: removeErr.message.slice(0, 300),
            cleanup_next_retry_at: nextRetry,
          })
          .eq('id', file.id);
      }
    }
  }
}

export const documentCleanupWorker = new DocumentCleanupWorker();
