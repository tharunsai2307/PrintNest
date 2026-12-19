import type { FastifyInstance } from 'fastify';
import type { HealthStatus } from '@quickxerox/shared';
import { env } from '../config/env';
import { sendSuccess } from '../lib/response';
import { getRedisClient } from '../lib/redis';

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/health', async (_request, reply) => {
    const payload: HealthStatus = {
      status: 'ok',
      service: 'quickxerox-api',
      version: '0.2.0',
      environment: env.NODE_ENV,
      timestamp: new Date().toISOString(),
      redis: getRedisClient() ? 'connected' : 'disabled',
    };
    return sendSuccess(reply, payload);
  });
}
