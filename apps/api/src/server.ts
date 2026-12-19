import { env } from './config/env';
import { initRedis } from './lib/redis';
import { buildApp } from './app';
import { documentCleanupWorker } from './workers/document-cleanup';

async function start(): Promise<void> {
  await initRedis({
    info: (msg) => console.info(msg),
    warn: (msg) => console.warn(msg),
  });

  const app = await buildApp();

  documentCleanupWorker.start(app.log);

  try {
    await app.listen({ port: env.PORT, host: env.HOST });
    app.log.info(`QuickXerox API listening on http://${env.HOST}:${env.PORT}`);
  } catch (err) {
    documentCleanupWorker.stop();
    app.log.error({ err }, 'Failed to start QuickXerox API');
    process.exit(1);
  }
}

void start();
