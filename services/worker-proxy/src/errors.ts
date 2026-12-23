import type { ProxyErrorCode, ProxyFailure } from '@gamebox/core';

/** An expected failure that the caller may see. Never carries upstream details. */
export class ProxyError extends Error {
  readonly status: number;
  readonly code: ProxyErrorCode;
  readonly provider: string | undefined;
  readonly headers: Record<string, string>;
  readonly details: Pick<ProxyFailure, 'canBypass' | 'used' | 'limit'>;

  constructor(
    status: number,
    code: ProxyErrorCode,
    options: {
      provider?: string;
      headers?: Record<string, string>;
      details?: Pick<ProxyFailure, 'canBypass' | 'used' | 'limit'>;
    } = {},
  ) {
    super(code);
    this.name = 'ProxyError';
    this.status = status;
    this.code = code;
    this.provider = options.provider;
    this.headers = options.headers ?? {};
    this.details = options.details ?? {};
  }

  toResponse(): Response {
    return Response.json(
      { code: this.code, ...(this.provider && { provider: this.provider }), ...this.details },
      { status: this.status, headers: { 'Cache-Control': 'no-store', ...this.headers } },
    );
  }
}

export const providerBusy = (provider: string, retryAfterSeconds: number): ProxyError =>
  new ProxyError(503, 'PROVIDER_BUSY', {
    provider,
    headers: { 'Retry-After': String(retryAfterSeconds) },
  });

/** One JSON line per event. Callers must never pass URLs or tokens: URLs can hold API keys. */
export function logEvent(event: string, details: Record<string, string | number>): void {
  console.error(JSON.stringify({ event, ...details }));
}
