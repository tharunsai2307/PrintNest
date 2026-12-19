import Fastify from 'fastify';
import cors from '@fastify/cors';
import { env } from './config/env';
import { registerErrorHandler } from './plugins/error-handler';
import { healthRoutes } from './routes/health';
import { authRoutes } from './routes/auth';
import { shopRoutes } from './routes/shops';
import { adminRoutes } from './routes/admin';

export async function buildApp() {
  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          '*.password',
          '*.serviceRoleKey',
        ],
        censor: '[REDACTED]',
      },
    },
  });

  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  await app.register(cors, {
    origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  registerErrorHandler(app);

  await app.register(
    async (v1) => {
      await v1.register(healthRoutes);
      await v1.register(authRoutes);
      await v1.register(shopRoutes);
      await v1.register(adminRoutes);
    },
    { prefix: '/api/v1' }
  );

  return app;
}
