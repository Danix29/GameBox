export interface Env {
  /** Comma-separated list of exact origins, e.g. "https://app.example,http://localhost:3000". */
  readonly ALLOWED_ORIGINS: string;
  /** Worker secret, unused until Phase 1. */
  readonly BGG_API_TOKEN?: string;
}
