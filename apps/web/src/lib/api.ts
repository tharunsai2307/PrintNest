import type { ApiResponse } from '@quickxerox/shared';
import { webEnv } from './env';
import { supabase } from './supabase';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function getAuthHeaders(extra?: HeadersInit): Promise<Headers> {
  const headers = new Headers(extra);
  if (supabase) {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.access_token) {
      headers.set('Authorization', `Bearer ${session.access_token}`);
    }
  }
  return headers;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = await getAuthHeaders(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }

  const url = `${webEnv.VITE_API_BASE_URL.replace(/\/$/, '')}${path}`;
  const response = await fetch(url, {
    ...options,
    headers,
  });

  const payload = (await response.json()) as ApiResponse<T>;

  if (!response.ok || !payload.success) {
    const err = !payload.success
      ? payload.error
      : { code: 'REQUEST_FAILED', message: 'Request failed' };
    let message = err.message;
    const details = err.details as { fieldErrors?: Record<string, string[]> } | undefined;
    if (details?.fieldErrors) {
      const firstField = Object.entries(details.fieldErrors).find(
        ([, msgs]) => Array.isArray(msgs) && msgs.length > 0
      );
      if (firstField) {
        message = `${err.message}: ${firstField[0]} — ${firstField[1][0]}`;
      }
    }
    throw new ApiClientError(response.status, err.code, message);
  }

  return payload.data;
}

export async function apiUpload<T>(path: string, formData: FormData): Promise<T> {
  const headers = await getAuthHeaders();
  const url = `${webEnv.VITE_API_BASE_URL.replace(/\/$/, '')}${path}`;
  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: formData,
  });

  const payload = (await response.json()) as ApiResponse<T>;
  if (!response.ok || !payload.success) {
    const err = !payload.success
      ? payload.error
      : { code: 'UPLOAD_FAILED', message: 'File upload failed' };
    throw new ApiClientError(response.status, err.code, err.message);
  }

  return payload.data;
}
