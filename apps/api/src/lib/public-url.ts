import type { FastifyRequest } from 'fastify';
import { env } from '../config/env';

function normalizeUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

function isLocalhostUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

/**
 * Resolves the public frontend base URL for QR codes and order tracking links.
 * Prefers an explicit non-localhost PUBLIC_APP_URL, then the request's Origin /
 * forwarded host on Vercel, then Vercel's injected production URL.
 */
export function resolvePublicAppUrl(request: FastifyRequest): string {
  const configured = normalizeUrl(env.PUBLIC_APP_URL);
  if (configured && !isLocalhostUrl(configured)) {
    return configured;
  }

  const origin = request.headers.origin;
  if (typeof origin === 'string' && /^https?:\/\//.test(origin) && !isLocalhostUrl(origin)) {
    return normalizeUrl(origin);
  }

  const forwardedHost = request.headers['x-forwarded-host'];
  const forwardedProto = request.headers['x-forwarded-proto'];
  if (typeof forwardedHost === 'string' && forwardedHost.length > 0) {
    const proto = typeof forwardedProto === 'string' ? forwardedProto : 'https';
    const candidate = normalizeUrl(`${proto}://${forwardedHost.split(',')[0].trim()}`);
    if (!isLocalhostUrl(candidate)) {
      return candidate;
    }
  }

  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return normalizeUrl(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  }

  if (process.env.VERCEL_URL) {
    return normalizeUrl(`https://${process.env.VERCEL_URL}`);
  }

  return configured;
}
