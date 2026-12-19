import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { WebSocket } from 'ws';
import {
  agentHeartbeatSchema,
  agentJobStatusSchema,
  registerPrintAgentSchema,
  type PrintAgent,
  type PrintJob,
  type PrintJobStatus,
} from '@quickxerox/shared';
import { requireAuth, requireRole } from '../middleware/auth';
import { supabaseAdmin } from '../lib/supabase';
import { sendSuccess } from '../lib/response';
import { AppError } from '../plugins/error-handler';
import { getOwnerShopOrThrow } from './owner-operations';

interface AuthenticatedAgent {
  id: string;
  shop_id: string;
  agent_name: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    printAgent?: AuthenticatedAgent;
  }
}

const ALLOWED_AGENT_JOB_TRANSITIONS: Record<PrintJobStatus, PrintJobStatus[]> = {
  CREATED: ['AGENT_RECEIVED', 'FAILED'],
  DISPATCHED: ['AGENT_RECEIVED', 'FAILED'],
  AGENT_RECEIVED: ['SUBMITTED_TO_SPOOLER', 'FAILED'],
  SUBMITTED_TO_SPOOLER: ['COMPLETED', 'FAILED'],
  FAILED: [],
  COMPLETED: [],
};

const agentSockets = new Map<string, WebSocket>();

async function verifyAgentToken(token: string): Promise<AuthenticatedAgent | null> {
  if (!token.startsWith('qx_agent_')) return null;
  const hash = crypto.createHash('sha256').update(token).digest('hex');

  const { data } = await supabaseAdmin
    .from('print_agents')
    .select('id, shop_id, agent_name, is_active')
    .eq('credential_hash', hash)
    .eq('is_active', true)
    .maybeSingle<AuthenticatedAgent & { is_active: boolean }>();

  if (!data) return null;
  return { id: data.id, shop_id: data.shop_id, agent_name: data.agent_name };
}

async function requirePrintAgent(
  request: FastifyRequest,
  _reply: FastifyReply
): Promise<void> {
  const auth = request.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    throw new AppError(401, 'AGENT_UNAUTHORIZED', 'Print agent credential required');
  }
  const token = auth.slice('Bearer '.length).trim();
  const agent = await verifyAgentToken(token);
  if (!agent) {
    throw new AppError(401, 'AGENT_INVALID_CREDENTIAL', 'Print agent credential is invalid or revoked');
  }
  request.printAgent = agent;
}

export async function printAgentRoutes(app: FastifyInstance): Promise<void> {
  const ownerGuard = [requireAuth, requireRole('SHOP_OWNER')];

  // -------------------------------------------------------------------------
  // Owner: Print Agent & Print Queue Management
  // -------------------------------------------------------------------------
  app.get('/owner/print-agents', { preHandler: ownerGuard }, async (request, reply) => {
    const shop = await getOwnerShopOrThrow(request.authUser!.id);
    const { data, error } = await supabaseAdmin
      .from('print_agents')
      .select('id, shop_id, agent_name, machine_name, credential_prefix, is_active, is_online, printers, last_seen_at, revoked_at, created_at')
      .eq('shop_id', shop.id)
      .order('created_at', { ascending: false });

    if (error) {
      throw new AppError(500, 'AGENTS_FETCH_FAILED', 'Unable to load print agents');
    }

    return sendSuccess(reply, { agents: (data ?? []) as PrintAgent[] });
  });

  app.post('/owner/print-agents', { preHandler: ownerGuard }, async (request, reply) => {
    const shop = await getOwnerShopOrThrow(request.authUser!.id);
    const body = registerPrintAgentSchema.parse(request.body);

    const rawCredential = `qx_agent_${crypto.randomBytes(24).toString('base64url')}`;
    const credentialHash = crypto.createHash('sha256').update(rawCredential).digest('hex');
    const credentialPrefix = rawCredential.slice(0, 14);

    const { data, error } = await supabaseAdmin
      .from('print_agents')
      .insert({
        shop_id: shop.id,
        agent_name: body.agent_name,
        machine_name: body.machine_name ?? null,
        credential_hash: credentialHash,
        credential_prefix: credentialPrefix,
        is_active: true,
        is_online: false,
      })
      .select('id, shop_id, agent_name, machine_name, credential_prefix, is_active, is_online, printers, last_seen_at, revoked_at, created_at')
      .single<PrintAgent>();

    if (error || !data) {
      throw new AppError(500, 'AGENT_REGISTER_FAILED', 'Unable to register print agent');
    }

    // Plaintext credential is returned ONCE at creation time
    return sendSuccess(reply, { agent: data, credential: rawCredential }, 201);
  });

  app.post('/owner/print-agents/:id/revoke', { preHandler: ownerGuard }, async (request, reply) => {
    const shop = await getOwnerShopOrThrow(request.authUser!.id);
    const { id } = request.params as { id: string };

    const { data, error } = await supabaseAdmin
      .from('print_agents')
      .update({
        is_active: false,
        is_online: false,
        revoked_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('shop_id', shop.id)
      .select('id')
      .maybeSingle();

    if (error || !data) {
      throw new AppError(404, 'AGENT_NOT_FOUND', 'Print agent not found');
    }

    const sock = agentSockets.get(id);
    if (sock && sock.readyState === 1) {
      sock.close(4003, 'Agent credential revoked');
      agentSockets.delete(id);
    }

    return sendSuccess(reply, { revoked: true });
  });

  app.get('/owner/print-jobs', { preHandler: ownerGuard }, async (request, reply) => {
    const shop = await getOwnerShopOrThrow(request.authUser!.id);
    const { data, error } = await supabaseAdmin
      .from('print_jobs')
      .select('*, orders!inner(order_number), order_items!inner(original_filename, copies, paper_size, print_mode, sidedness)')
      .eq('shop_id', shop.id)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      throw new AppError(500, 'PRINT_JOBS_FAILED', 'Unable to load print queue');
    }

    return sendSuccess(reply, { jobs: data ?? [] });
  });

  // Dispatch idempotent print jobs for an eligible order
  app.post('/owner/orders/:id/print-jobs', { preHandler: ownerGuard }, async (request, reply) => {
    const shop = await getOwnerShopOrThrow(request.authUser!.id);
    const { id } = request.params as { id: string };
    const { printer_name } = (request.body as { printer_name?: string } | undefined) ?? {};

    const { data: order } = await supabaseAdmin
      .from('orders')
      .select('*')
      .eq('id', id)
      .eq('shop_id', shop.id)
      .maybeSingle<Record<string, unknown>>();

    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
    }

    if (order.payment_method === 'ONLINE_PAYMENT' && order.payment_status !== 'PAID') {
      throw new AppError(
        409,
        'PAYMENT_REQUIRED',
        'Online orders cannot be queued for printing before payment verification'
      );
    }

    if (order.order_status === 'CANCELLED' || order.order_status === 'EXPIRED') {
      throw new AppError(409, 'ORDER_NOT_PRINTABLE', 'Cancelled or expired orders cannot be printed');
    }

    const { data: items } = await supabaseAdmin
      .from('order_items')
      .select('*')
      .eq('order_id', id);

    if (!items || items.length === 0) {
      throw new AppError(400, 'NO_ORDER_ITEMS', 'Order has no printable items');
    }

    const { data: onlineAgent } = await supabaseAdmin
      .from('print_agents')
      .select('id')
      .eq('shop_id', shop.id)
      .eq('is_active', true)
      .eq('is_online', true)
      .limit(1)
      .maybeSingle<{ id: string }>();

    const createdJobs: PrintJob[] = [];
    for (const item of items as Array<Record<string, unknown>>) {
      const { data: existingJob } = await supabaseAdmin
        .from('print_jobs')
        .select('*')
        .eq('order_item_id', String(item.id))
        .in('job_status', ['CREATED', 'DISPATCHED', 'AGENT_RECEIVED', 'SUBMITTED_TO_SPOOLER', 'COMPLETED'])
        .maybeSingle<PrintJob>();

      if (existingJob) {
        createdJobs.push(existingJob);
        continue;
      }

      const { data: job, error: jobErr } = await supabaseAdmin
        .from('print_jobs')
        .insert({
          shop_id: shop.id,
          order_id: id,
          order_item_id: String(item.id),
          order_file_id: String(item.order_file_id),
          agent_id: onlineAgent?.id ?? null,
          job_status: onlineAgent ? 'DISPATCHED' : 'CREATED',
          printer_name: printer_name ?? null,
          dispatched_at: onlineAgent ? new Date().toISOString() : null,
        })
        .select('*')
        .single<PrintJob>();

      if (!jobErr && job) {
        createdJobs.push(job);
      }
    }

    // Push real-time job notification to connected Windows Print Agent
    if (onlineAgent) {
      const sock = agentSockets.get(onlineAgent.id);
      if (sock && sock.readyState === 1) {
        sock.send(
          JSON.stringify({
            type: 'PRINT_JOBS_AVAILABLE',
            orderId: id,
            jobIds: createdJobs.map((j) => j.id),
          })
        );
      }
    }

    return sendSuccess(reply, { jobs: createdJobs }, 201);
  });

  // Explicit owner-controlled reprint (audited, increments attempt_number)
  app.post(
    '/owner/print-jobs/:jobId/reprint',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const shop = await getOwnerShopOrThrow(request.authUser!.id);
      const { jobId } = request.params as { jobId: string };
      const { reason } = (request.body as { reason?: string } | undefined) ?? {};

      const { data: oldJob } = await supabaseAdmin
        .from('print_jobs')
        .select('*')
        .eq('id', jobId)
        .eq('shop_id', shop.id)
        .maybeSingle<PrintJob>();

      if (!oldJob) {
        throw new AppError(404, 'PRINT_JOB_NOT_FOUND', 'Print job not found');
      }

      if (oldJob.job_status !== 'FAILED' && oldJob.job_status !== 'SUBMITTED_TO_SPOOLER') {
        throw new AppError(
          409,
          'REPRINT_NOT_ALLOWED',
          `Cannot reprint a job in status ${oldJob.job_status}`
        );
      }

      // Mark previous job COMPLETED/FAILED if needed so uq_active_print_job_per_item allows new attempt
      if (oldJob.job_status === 'SUBMITTED_TO_SPOOLER') {
        await supabaseAdmin
          .from('print_jobs')
          .update({ job_status: 'FAILED', error_message: reason ?? 'Owner requested reprint' })
          .eq('id', oldJob.id);
      }

      const { data: onlineAgent } = await supabaseAdmin
        .from('print_agents')
        .select('id')
        .eq('shop_id', shop.id)
        .eq('is_active', true)
        .eq('is_online', true)
        .limit(1)
        .maybeSingle<{ id: string }>();

      const { data: newJob, error: newErr } = await supabaseAdmin
        .from('print_jobs')
        .insert({
          shop_id: shop.id,
          order_id: oldJob.order_id,
          order_item_id: oldJob.order_item_id,
          order_file_id: oldJob.order_file_id,
          agent_id: onlineAgent?.id ?? null,
          job_status: onlineAgent ? 'DISPATCHED' : 'CREATED',
          attempt_number: oldJob.attempt_number + 1,
          printer_name: oldJob.printer_name,
          dispatched_at: onlineAgent ? new Date().toISOString() : null,
        })
        .select('*')
        .single<PrintJob>();

      if (newErr || !newJob) {
        throw new AppError(500, 'REPRINT_FAILED', 'Unable to create reprint job');
      }

      if (onlineAgent) {
        await supabaseAdmin.from('print_agent_events').insert({
          agent_id: onlineAgent.id,
          shop_id: shop.id,
          print_job_id: newJob.id,
          event_type: 'OWNER_REPRINT_REQUESTED',
          message: reason ?? `Reprint attempt #${newJob.attempt_number}`,
        });

        const sock = agentSockets.get(onlineAgent.id);
        if (sock && sock.readyState === 1) {
          sock.send(
            JSON.stringify({
              type: 'PRINT_JOBS_AVAILABLE',
              orderId: newJob.order_id,
              jobIds: [newJob.id],
            })
          );
        }
      }

      return sendSuccess(reply, { job: newJob }, 201);
    }
  );

  // -------------------------------------------------------------------------
  // Desktop Print Agent Endpoints (Authenticated via shop-scoped Bearer token)
  // -------------------------------------------------------------------------
  app.post('/agent/heartbeat', { preHandler: [requirePrintAgent] }, async (request, reply) => {
    const agent = request.printAgent!;
    const body = agentHeartbeatSchema.parse(request.body ?? {});

    await supabaseAdmin
      .from('print_agents')
      .update({
        is_online: true,
        machine_name: body.machine_name ?? undefined,
        printers: body.printers,
        last_seen_at: new Date().toISOString(),
      })
      .eq('id', agent.id)
      .eq('shop_id', agent.shop_id);

    return sendSuccess(reply, { ok: true, shop_id: agent.shop_id });
  });

  app.get('/agent/jobs', { preHandler: [requirePrintAgent] }, async (request, reply) => {
    const agent = request.printAgent!;
    const { data, error } = await supabaseAdmin
      .from('print_jobs')
      .select('*, order_items!inner(original_filename, paper_size, print_mode, sidedness, orientation, copies, page_selection)')
      .eq('shop_id', agent.shop_id)
      .in('job_status', ['CREATED', 'DISPATCHED'])
      .order('created_at', { ascending: true })
      .limit(20);

    if (error) {
      throw new AppError(500, 'AGENT_JOBS_FAILED', 'Unable to fetch print jobs');
    }

    return sendSuccess(reply, { jobs: data ?? [] });
  });

  app.get(
    '/agent/jobs/:jobId/download',
    { preHandler: [requirePrintAgent] },
    async (request, reply) => {
      const agent = request.printAgent!;
      const { jobId } = request.params as { jobId: string };

      const { data: job } = await supabaseAdmin
        .from('print_jobs')
        .select('id, shop_id, order_file_id, job_status')
        .eq('id', jobId)
        .eq('shop_id', agent.shop_id)
        .maybeSingle<{ id: string; shop_id: string; order_file_id: string; job_status: string }>();

      if (!job) {
        throw new AppError(404, 'PRINT_JOB_NOT_FOUND', 'Print job not found for this shop');
      }

      const { data: file } = await supabaseAdmin
        .from('order_files')
        .select('storage_bucket, storage_key, file_status, deleted_at, mime_type, original_filename')
        .eq('id', job.order_file_id)
        .eq('shop_id', agent.shop_id)
        .maybeSingle<Record<string, unknown>>();

      if (!file || file.file_status !== 'AVAILABLE' || file.deleted_at !== null) {
        throw new AppError(410, 'FILE_UNAVAILABLE', 'Document is no longer available');
      }

      const { data: signed, error: signErr } = await supabaseAdmin.storage
        .from(String(file.storage_bucket))
        .createSignedUrl(String(file.storage_key), 60);

      if (signErr || !signed?.signedUrl) {
        throw new AppError(500, 'SIGNED_URL_FAILED', 'Unable to generate download link');
      }

      return sendSuccess(reply, {
        download_url: signed.signedUrl,
        mime_type: String(file.mime_type),
        original_filename: String(file.original_filename),
        expires_in_seconds: 60,
      });
    }
  );

  app.post(
    '/agent/jobs/:jobId/status',
    { preHandler: [requirePrintAgent] },
    async (request, reply) => {
      const agent = request.printAgent!;
      const { jobId } = request.params as { jobId: string };
      const body = agentJobStatusSchema.parse(request.body);

      const { data: job } = await supabaseAdmin
        .from('print_jobs')
        .select('*')
        .eq('id', jobId)
        .eq('shop_id', agent.shop_id)
        .maybeSingle<PrintJob>();

      if (!job) {
        throw new AppError(404, 'PRINT_JOB_NOT_FOUND', 'Print job not found');
      }

      // Idempotent retry handling: if already at target status, return cleanly
      if (job.job_status === body.status) {
        return sendSuccess(reply, { job, idempotent: true });
      }

      const allowedTargets = ALLOWED_AGENT_JOB_TRANSITIONS[job.job_status] ?? [];
      if (!allowedTargets.includes(body.status)) {
        throw new AppError(
          409,
          'INVALID_PRINT_JOB_TRANSITION',
          `Cannot transition print job from ${job.job_status} to ${body.status}`
        );
      }

      const now = new Date().toISOString();
      const patch: Record<string, unknown> = {
        job_status: body.status,
        agent_id: agent.id,
        ...(body.printer_name ? { printer_name: body.printer_name } : {}),
        ...(body.spooler_job_id ? { spooler_job_id: body.spooler_job_id } : {}),
        ...(body.error_message ? { error_message: body.error_message } : {}),
        ...(body.status === 'AGENT_RECEIVED' ? { received_at: now } : {}),
        ...(body.status === 'SUBMITTED_TO_SPOOLER' ? { submitted_at: now } : {}),
      };

      const { data: updated } = await supabaseAdmin
        .from('print_jobs')
        .update(patch)
        .eq('id', jobId)
        .select('*')
        .single<PrintJob>();

      await supabaseAdmin.from('print_agent_events').insert({
        agent_id: agent.id,
        shop_id: agent.shop_id,
        print_job_id: jobId,
        event_type: body.status,
        message: body.error_message ?? body.printer_name ?? null,
      });

      if (body.status === 'SUBMITTED_TO_SPOOLER') {
        await supabaseAdmin
          .from('orders')
          .update({ order_status: 'SUBMITTED_TO_PRINTER' })
          .eq('id', job.order_id)
          .in('order_status', ['CONFIRMED', 'PRINTING']);

        await supabaseAdmin.from('order_status_history').insert({
          order_id: job.order_id,
          shop_id: agent.shop_id,
          actor_type: 'PRINT_AGENT',
          to_status: 'SUBMITTED_TO_PRINTER',
          remarks: `Submitted to Windows spooler (${body.printer_name ?? 'default printer'})`,
        });
      }

      return sendSuccess(reply, { job: updated });
    }
  );

  // Outbound authenticated WebSocket for Windows Desktop Print Agent
  app.get('/ws/agent', { websocket: true }, async (socket, request) => {
    const auth = request.headers.authorization;
    const queryToken = (request.query as { token?: string }).token;
    const rawToken =
      auth && auth.startsWith('Bearer ') ? auth.slice('Bearer '.length).trim() : queryToken ?? '';

    const agent = await verifyAgentToken(rawToken);
    if (!agent) {
      socket.close(4001, 'Invalid print agent credential');
      return;
    }

    agentSockets.set(agent.id, socket);
    await supabaseAdmin
      .from('print_agents')
      .update({ is_online: true, last_seen_at: new Date().toISOString() })
      .eq('id', agent.id);

    socket.on('close', () => {
      agentSockets.delete(agent.id);
      void supabaseAdmin
        .from('print_agents')
        .update({ is_online: false })
        .eq('id', agent.id);
    });
  });
}
