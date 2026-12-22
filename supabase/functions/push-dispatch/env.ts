/** Supabase provides the first three by itself. The rest are secrets of the function. */
export interface DispatchEnv {
  SUPABASE_URL?: string | undefined;
  SUPABASE_ANON_KEY?: string | undefined;
  /** Only read here, on the server. It is not in the repository nor in the web app. */
  SUPABASE_SERVICE_ROLE_KEY?: string | undefined;
  VAPID_PUBLIC_KEY?: string | undefined;
  VAPID_PRIVATE_KEY?: string | undefined;
  VAPID_SUBJECT?: string | undefined;
  /** Where the app is served from, separated by commas. Nobody else can call from a browser. */
  ALLOWED_ORIGINS?: string | undefined;
  /** For a scheduled call, which has no session. */
  PUSH_DISPATCH_SECRET?: string | undefined;
}

export interface DispatchDeps {
  fetch: typeof fetch;
  now: () => number;
  log: (event: string, details: Record<string, string | number>) => void;
}

export const REQUEST_TIMEOUT_MS = 10_000;
