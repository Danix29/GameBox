import type { Deps } from './env.ts';
import { logEvent, ProxyError } from './errors.ts';

const TIMEOUT_MS = 15_000;
const MAX_CHARS = 10_000_000;

/**
 * Calls a provider. Every URL is built from a fixed host plus validated values, and
 * redirects are refused, so no request can be steered to another address.
 */
export async function callProvider(
  deps: Deps,
  provider: string,
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  try {
    return await deps.fetch(url, {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    logEvent('provider_unreachable', {
      provider,
      reason: error instanceof Error ? error.name : 'unknown',
    });
    throw new ProxyError(502, 'PROVIDER_ERROR', { provider });
  }
}

export function providerFailure(provider: string, response: Response): ProxyError {
  logEvent('provider_failed', { provider, status: response.status });
  return new ProxyError(502, 'PROVIDER_ERROR', { provider });
}

/** Reads a body in pieces and stops at the limit, whatever Content-Length says. */
export async function readLimited(
  message: Request | Response,
  maxChars: number,
  onTooLarge: () => ProxyError,
): Promise<string> {
  if (!message.body) return '';
  const reader = message.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    text += decoder.decode(chunk.value, { stream: true });
    if (text.length > maxChars) {
      // Not awaited: some sources only settle when their other reader ends too.
      reader.cancel().catch(() => undefined);
      throw onTooLarge();
    }
  }
  return text + decoder.decode();
}

export const readProviderText = (provider: string, response: Response): Promise<string> =>
  readLimited(response, MAX_CHARS, () => providerFailure(provider, response));

export async function readProviderJson(provider: string, response: Response): Promise<unknown> {
  const text = await readProviderText(provider, response);
  try {
    return JSON.parse(text);
  } catch {
    throw providerFailure(provider, response);
  }
}
