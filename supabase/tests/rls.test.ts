import { expect, test } from 'vitest';
import { createDatabase, read, sqlFiles } from './database.ts';

test.concurrent.each(sqlFiles('.'))('%s passes on a fresh database', { timeout: 60_000 }, async (file) => {
  const db = await createDatabase();
  try {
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
