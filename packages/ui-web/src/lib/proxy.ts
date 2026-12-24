import {
  bggSearchResultSchema,
  externalGamesSchema,
  externalSyncResultSchema,
  proxyErrorSchema,
  translateResponseSchema,
  type ExternalGame,
  type ExternalSyncResult,
  type BggSearchResult,
  type ProxyFailure as FailureBody,
} from '@gamebox/core';
import { musicSearchResultSchema, type MusicSearchQuery, type MusicSearchResult } from '@gamebox/core/music';
import { shelfScanResponseSchema, type ShelfScanResponse } from '@gamebox/core/shelf-scan';
import type * as z from 'zod/mini';
import { UserError } from './errors.ts';
import { supabase } from './supabase.ts';

const PROVIDERS: Record<string, string> = {
  bgg: 'BoardGameGeek',
  steam: 'Steam',
  igdb: 'IGDB',
  deepl: 'DeepL',
  gemini: 'Google Gemini',
  youtube: 'YouTube',
};
const BUSY_ATTEMPTS = 3;
const MAX_RETRY_SECONDS = 20;

/** A refusal from the proxy. The code lets a screen react; the message is ready to show. */
export class ProxyFailure extends UserError {
  readonly code: FailureBody['code'];
  constructor(readonly body: FailureBody) {
    super(describe(body));
    this.code = body.code;
  }
}

function describe(body: FailureBody): string {
  const provider = PROVIDERS[body.provider ?? ''] ?? 'El servicio';
  switch (body.code) {
    case 'PROVIDER_NOT_CONFIGURED':
      return provider === 'BoardGameGeek'
        ? 'La conexión con BoardGameGeek todavía no está activada. Mientras tanto, descarga tu colección en CSV desde su web e impórtala aquí.'
        : `La conexión con ${provider} todavía no está activada.`;
    case 'PROVIDER_BUSY':
      return `${provider} está preparando la respuesta. Prueba otra vez en un minuto.`;
    case 'PROVIDER_QUOTA':
      return body.provider === 'deepl'
        ? `${provider} ha llegado a su límite gratuito de este mes.`
        : `${provider} ha llegado a su límite gratuito. Prueba más tarde o mañana.`;
    case 'ACCOUNT_NOT_FOUND':
      return `${provider} no conoce ese nombre de usuario.`;
    case 'ACCOUNT_PRIVATE':
      return 'Steam no muestra tus juegos. En Steam, abre Editar perfil, Privacidad, y pon «Detalles de los juegos» en Público.';
    case 'RATE_LIMITED':
      return 'Demasiadas peticiones seguidas. Espera un minuto.';
    case 'UNAUTHORIZED':
      return 'Tu sesión ha caducado. Vuelve a entrar.';
    case 'SOFT_LIMIT_REACHED':
    case 'HARD_LIMIT_REACHED':
      return `Hoy ya has leído ${body.used} fotos. Mañana podrás seguir.`;
    case 'ADULTS_ONLY':
      return 'Google solo permite leer fotos con su IA a mayores de 18 años.';
    case 'PAYLOAD_TOO_LARGE':
      return 'La foto pesa demasiado. Haz otra desde un poco más lejos.';
    case 'INVALID_REQUEST':
      return 'Revisa lo que has escrito.';
    default:
      return `${provider} no responde bien ahora mismo. Prueba más tarde.`;
  }
}

let base: URL | null | undefined;
const proxyUrl = () => (base ??= URL.parse(String(import.meta.env['VITE_PROXY_URL'] ?? '')));
export const hasProxy = () => proxyUrl() !== null;

const wait = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

async function call<T>(path: string, schema: z.ZodMiniType<T>, init: RequestInit = {}): Promise<T> {
  const proxy = proxyUrl();
  if (!proxy) throw new UserError('Esta copia de GameBox no tiene conectados los servicios externos.');
  const { data } = await supabase().auth.getSession();
  if (!data.session) throw new ProxyFailure({ code: 'UNAUTHORIZED' });

  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(new URL(path, proxy), {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${data.session.access_token}` },
    });
    const body: unknown = await response.json().catch(() => null);
    if (response.ok) return schema.parse(body);

    const failure = proxyErrorSchema.safeParse(body).data;
    const retryAfter = Number(response.headers.get('Retry-After'));
    if (failure?.code !== 'PROVIDER_BUSY' || attempt === BUSY_ATTEMPTS || retryAfter > MAX_RETRY_SECONDS) {
      throw new ProxyFailure(failure ?? { code: 'PROVIDER_ERROR' });
    }
    await wait(retryAfter);
  }
}

const query = (values: Record<string, string>) => new URLSearchParams(values).toString();

export const getSteamLibrary = (steamId: string): Promise<ExternalSyncResult> =>
  call(`/api/steam/owned?${query({ steamId })}`, externalSyncResultSchema);

export const getBggCollection = (username: string): Promise<ExternalSyncResult> =>
  call(`/api/bgg/collection?${query({ username })}`, externalSyncResultSchema);

export const getBggGames = async (ids: readonly string[]): Promise<ExternalGame[]> =>
  (await call(`/api/bgg/thing?${query({ ids: ids.join(',') })}`, externalGamesSchema)).games;

export const searchIgdb = async (text: string): Promise<ExternalGame[]> =>
  (await call(`/api/igdb/search?${query({ q: text })}`, externalGamesSchema)).games;

/** Names only, best first. Covers come with getBggGames(). */
export const searchBgg = async (text: string): Promise<BggSearchResult['results']> =>
  (await call(`/api/bgg/search?${query({ q: text })}`, bggSearchResultSchema)).results;

export const scanShelf = (photo: Blob, bypassSoftLimit: boolean): Promise<ShelfScanResponse> =>
  call(`/api/vision/scan-shelf?${query({ bypassSoftLimit: String(bypassSoftLimit) })}`, shelfScanResponseSchema, {
    method: 'POST',
    headers: { 'Content-Type': photo.type },
    body: photo,
  });

export const searchMusic = ({ q, kind, mood }: MusicSearchQuery): Promise<MusicSearchResult> =>
  call(`/api/music/search?${query({ q, kind, ...(mood && { mood }) })}`, musicSearchResultSchema);

export const describeVideo = (id: string): Promise<MusicSearchResult> =>
  call(`/api/music/video?${query({ id })}`, musicSearchResultSchema);

export const translate = async (text: string): Promise<string> =>
  (
    await call('/api/translate', translateResponseSchema, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    })
  ).text;
