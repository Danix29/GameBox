import * as z from 'zod/mini';
import type { Deps } from '../env.ts';
import { ProxyError, providerBusy } from '../errors.ts';
import { TtlCache } from '../ttl-cache.ts';
import { callProvider, providerFailure, readProviderJson } from '../upstream.ts';

const API = 'https://api-free.deepl.com/v2/translate';
const QUOTA_EXCEEDED = 456;
/** Each letter counts against the month, also when whoever asked could not save the answer. */
const CACHE_TTL_MS = 60 * 60_000;

const responseSchema = z.object({ translations: z.tuple([z.object({ text: z.string().check(z.minLength(1)) })]) });

export function createDeepl(deps: Deps) {
  const done = new TtlCache<{ text: string }>(100, deps.now);
  return {
    async translate(text: string, apiKey: string): Promise<{ text: string }> {
      const cached = done.get(text);
      if (cached) return cached;
      const response = await callProvider(deps, 'deepl', API, {
        method: 'POST',
        headers: { Authorization: `DeepL-Auth-Key ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: [text], source_lang: 'EN', target_lang: 'ES' }),
      });
      if (response.status === QUOTA_EXCEEDED) throw new ProxyError(503, 'PROVIDER_QUOTA', { provider: 'deepl' });
      if (response.status === 429) throw providerBusy('deepl', 10);
      if (!response.ok) throw providerFailure('deepl', response);
      const body = responseSchema.safeParse(await readProviderJson('deepl', response));
      if (!body.success) throw providerFailure('deepl', response);
      const translation = { text: body.data.translations[0].text };
      done.set(text, translation, CACHE_TTL_MS);
      return translation;
    },
  };
}
