import type { IncomingMessage, ServerResponse } from 'node:http';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import { env } from './config/env';
import { getRedisClient } from './lib/redis';
import { registerErrorHandler } from './plugins/error-handler';
import { healthRoutes } from './routes/health';
import { authRoutes } from './routes/auth';
import { shopRoutes } from './routes/shops';
import { adminRoutes } from './routes/admin';
import { ownerApplicationRoutes } from './routes/owner-applications';
import { adminApplicationRoutes } from './routes/admin-applications';
import { adminShopRoutes } from './routes/admin-shops';
import { ownerQrAndOrderRoutes } from './routes/owner-qr-orders';
import { ownerOperationRoutes } from './routes/owner-operations';
import { paymentRoutes } from './routes/payments';
import { printAgentRoutes } from './routes/print-agents';
import { publicOrderingRoutes } from './routes/public-ordering';
import { wsRoutes } from './routes/ws';

export async function buildApp() {
  const app = Fastify({
    bodyLimit: 1048576,
    logger: {
      level: env.LOG_LEVEL,
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          '*.password',
          '*.serviceRoleKey',
          '*.account_number',
          '*.account_number_encrypted',
          '*.ifsc_code',
          '*.upi_id',
          '*.signed_url',
          '*.download_url',
          '*.credential',
          '*.razorpay_signature',
          '*.tracking_token',
        ],
        censor: '[REDACTED]',
      },
    },
  });

  await app.register(helmet, {
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  });

  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  await app.register(cors, {
    origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  const redis = getRedisClient();
  await app.register(rateLimit, {
    max: env.RATE_LIMIT_MAX,
    timeWindow: env.RATE_LIMIT_WINDOW_MS,
    ...(redis ? { redis } : {}),
  });

  await app.register(multipart, {
    limits: {
      fileSize: 10 * 1024 * 1024, // 10 MB
      files: 1,
    },
  });

  await app.register(websocket);

  registerErrorHandler(app);

  app.get('/', async () => ({
    success: true,
    data: {
      service: 'quickxerox-api',
      version: '0.2.0',
      health: '/api/v1/health',
    },
  }));

  await app.register(
    async (v1) => {
      await v1.register(healthRoutes);
      await v1.register(authRoutes);
      await v1.register(shopRoutes);
      await v1.register(adminRoutes);
      await v1.register(ownerApplicationRoutes);
      await v1.register(adminApplicationRoutes);
      await v1.register(adminShopRoutes);
      await v1.register(ownerQrAndOrderRoutes);
      await v1.register(ownerOperationRoutes);
      await v1.register(paymentRoutes);
      await v1.register(printAgentRoutes);
      await v1.register(publicOrderingRoutes);
      await v1.register(wsRoutes);
    },
    { prefix: '/api/v1' }
  );

  return app;
}

let vercelAppPromise: ReturnType<typeof buildApp> | null = null;

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (!vercelAppPromise) {
    vercelAppPromise = buildApp().then(async (app) => {
      await app.ready();
      return app;
    });
  }
  const app = await vercelAppPromise;
  app.server.emit('request', req, res);
}
