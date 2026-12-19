import { env } from './config/env';
import { buildApp } from './app';

async function start(): Promise<void> {
  const app = await buildApp();

  try {
    await app.listen({ port: env.PORT, host: env.HOST });
    app.log.info(`QuickXerox API listening on http://${env.HOST}:${env.PORT}`);
  } catch (err) {
    app.log.error({ err }, 'Failed to start QuickXerox API');
    process.exit(1);
  }
}

void start();
