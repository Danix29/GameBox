import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { expect, test } from 'vitest';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

/** Minimal stand-in for what the Supabase platform provides before any migration runs. */
const PLATFORM_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema extensions;
  create extension pgcrypto schema extensions;
  create schema auth;
  create table auth.users (
    id uuid primary key,
    email text unique,
    raw_user_meta_data jsonb
  );
  create function auth.uid() returns uuid language sql stable as $$
    select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
  $$;
  grant usage on schema auth, extensions, public to anon, authenticated, service_role;
  -- Supabase grants everything on new public objects by default; the migration must undo it.
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

test('phase 0 migration enforces the RLS contract', { timeout: 60_000 }, async () => {
  const db = await PGlite.create({ extensions: { pgcrypto } });
  try {
    await db.exec(PLATFORM_STUB);
    const migrations = readdirSync(new URL('../migrations/', import.meta.url)).sort();
    for (const file of migrations) await db.exec(read(`../migrations/${file}`));

    const results = await db.exec(read('./0001_rls_verify.sql'));
    expect(results.flatMap((result) => result.rows)).toContainEqual({ result: 'RLS_VERIFY_OK' });

    const leftovers = await db.query('select id from public.profiles');
    expect(leftovers.rows).toHaveLength(0);
  } finally {
    await db.close();
  }
});
