import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { expect, test } from 'vitest';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
const sqlFiles = (folder: string): string[] =>
  readdirSync(new URL(folder, import.meta.url))
    .filter((file) => file.endsWith('.sql'))
    .sort();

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
  create schema storage;
  create table storage.buckets (
    id text primary key, name text not null, public boolean default false,
    file_size_limit bigint, allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id), name text
  );
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$
    select (string_to_array(name, '/'))[1:cardinality(string_to_array(name, '/')) - 1]
  $$;
  create schema realtime;
  create table realtime.messages (
    id uuid primary key default gen_random_uuid(), topic text not null, extension text not null,
    payload jsonb, event text, private boolean default false
  );
  alter table realtime.messages enable row level security;
  create function realtime.topic() returns text language sql stable as $$
    select nullif(current_setting('realtime.topic', true), '')
  $$;
  create function realtime.send(payload jsonb, event text, topic text, private boolean default true)
  returns void language sql as $$
    insert into realtime.messages (payload, event, topic, private, extension)
    values ($1, $2, $3, $4, 'broadcast')
  $$;
  grant select, insert, update on realtime.messages to anon, authenticated, service_role;
  grant usage on schema auth, extensions, public, realtime, storage to anon, authenticated, service_role;
  grant all on storage.objects, storage.buckets to anon, authenticated, service_role;
  -- Supabase grants everything on new public objects by default; the migration must undo it.
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

test.concurrent.each(sqlFiles('.'))('%s passes on a fresh database', { timeout: 60_000 }, async (file) => {
  const db = await PGlite.create({ extensions: { pgcrypto } });
  try {
    await db.exec(PLATFORM_STUB);
    for (const migration of sqlFiles('../migrations/')) {
      await db.exec(read(`../migrations/${migration}`));
    }

    const results = await db.exec(read(`./${file}`));
    expect(results.flatMap((result) => result.rows)).toContainEqual({ result: 'RLS_VERIFY_OK' });

    const leftovers = await db.query(
      `select id from public.profiles union all select id from public.games
       union all select id from public.tinder_rooms union all select id from realtime.messages
       union all select id from public.play_sessions union all select id from public.notification_inbox`,
    );
    expect(leftovers.rows).toHaveLength(0);
  } finally {
    await db.close();
  }
});
