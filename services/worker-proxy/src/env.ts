interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  /** Comma-separated list of exact origins, e.g. "https://app.example,http://localhost:3000". */
  readonly ALLOWED_ORIGINS: string;
  readonly API_LIMITER: RateLimiter;
  /** Stricter: each translation spends a shared monthly quota. */
  readonly TRANSLATE_LIMITER: RateLimiter;
  /** A hundred searches a day for everybody is all that YouTube gives. */
  readonly MUSIC_LIMITER: RateLimiter;
  readonly SCAN_LIMITER: RateLimiter;
  /** Which model reads the photos. Public, so it can change without touching code. */
  readonly GEMINI_MODEL?: string;

  // Everything below comes from `wrangler secret put`. Missing values answer 503.
  readonly SUPABASE_URL?: string;
  readonly SUPABASE_ANON_KEY?: string;
  readonly BGG_BEARER_TOKEN?: string;
  readonly STEAM_API_KEY?: string;
  readonly IGDB_CLIENT_ID?: string;
  readonly IGDB_CLIENT_SECRET?: string;
  readonly DEEPL_API_KEY?: string;
  readonly GEMINI_API_KEY?: string;
  readonly YOUTUBE_API_KEY?: string;
  /** Optional: without them there are just no suggestions from Spotify. */
  readonly SPOTIFY_CLIENT_ID?: string;
  readonly SPOTIFY_CLIENT_SECRET?: string;
}

/** Side effects of the outside world, replaced in tests. */
export interface Deps {
  fetch(url: string, init: RequestInit): Promise<Response>;
  sleep(ms: number): Promise<void>;
  now(): number;
}
