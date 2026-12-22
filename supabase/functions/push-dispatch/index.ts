/** Entry point on Supabase Edge Functions. Everything testable is in the other files. */
import type { DispatchEnv } from './env.ts';
import { handleRequest } from './handler.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response>): void;
};

const env: DispatchEnv = {
  SUPABASE_URL: Deno.env.get('SUPABASE_URL'),
  SUPABASE_ANON_KEY: Deno.env.get('SUPABASE_ANON_KEY'),
  SUPABASE_SERVICE_ROLE_KEY: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  VAPID_PUBLIC_KEY: Deno.env.get('VAPID_PUBLIC_KEY'),
  VAPID_PRIVATE_KEY: Deno.env.get('VAPID_PRIVATE_KEY'),
  VAPID_SUBJECT: Deno.env.get('VAPID_SUBJECT'),
  ALLOWED_ORIGINS: Deno.env.get('ALLOWED_ORIGINS'),
  PUSH_DISPATCH_SECRET: Deno.env.get('PUSH_DISPATCH_SECRET'),
};

Deno.serve((request) =>
  handleRequest(request, env, {
    fetch: (input, init) => fetch(input, init),
    now: () => Date.now(),
    log: (event, details) => console.log(JSON.stringify({ event, ...details })),
  }),
);
