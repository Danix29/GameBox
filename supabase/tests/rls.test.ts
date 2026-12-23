import { expect, test } from 'vitest';
import { createDatabase, read, sqlFiles } from './database.ts';

test.concurrent.each(sqlFiles('.'))('%s passes on a fresh database', { timeout: 60_000 }, async (file) => {
  const db = await createDatabase();
  try {
    const results = await db.exec(read(`./${file}`));
    expect(results.flatMap((result) => result.rows)).toContainEqual({ result: 'RLS_VERIFY_OK' });

    const leftovers = await db.query(
      `select id from public.profiles
       -- The eight party games of the app come with the migrations.
       union all select id from public.games where not external_ids ? 'builtin_slug'
       union all select id from public.tinder_rooms union all select id from realtime.messages
       union all select id from public.play_sessions union all select id from public.notification_inbox
       union all select id from public.party_word_packs union all select id from public.live_table_rooms
       union all select id from public.hangout_expenses union all select id from public.hangout_polls
       union all select id from public.game_playlists union all select id from public.game_playlist_tracks`,
    );
    expect(leftovers.rows).toHaveLength(0);
  } finally {
    await db.close();
  }
});
