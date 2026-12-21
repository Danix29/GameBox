import { describe, expect, it } from 'vitest';
import {
  bggUsernameSchema,
  coverUrlSchema,
  createExternalGame,
  customGameInputSchema,
  externalGameSchema,
  externalIdsSchema,
  gameSchema,
  intInRange,
  libraryItemSchema,
  steamCoverUrl,
  steamIdSchema,
  translateRequestSchema,
} from '../src/index.ts';
import { GROUP, makeGame, makeItem, omit, uuid } from './fixtures.ts';

describe('identifiers', () => {
  it('accepts numeric ids and package names only', () => {
    expect(externalIdsSchema.safeParse({ bgg_id: '13', android_pkg: 'com.mojang.minecraftpe' }).success).toBe(true);
    for (const ids of [{ bgg_id: '0' }, { bgg_id: 13 }, { steam_appid: '1 or 1' }, { android_pkg: 'nope' }, { other: '1' }]) {
      expect(externalIdsSchema.safeParse(ids).success).toBe(false);
    }
  });
  it('rejects anything that could change the address of a provider call', () => {
    expect(steamIdSchema.safeParse('76561197960435530').success).toBe(true);
    expect(steamIdSchema.safeParse('76561197960435530&x=1').success).toBe(false);
    expect(bggUsernameSchema.parse(' Zoé_9 ')).toBe('Zoé_9');
    for (const name of ['', 'a&b', 'a/b', 'a?b', 'a#b', 'a%20b', 'x'.repeat(41)]) {
      expect(bggUsernameSchema.safeParse(name).success, name).toBe(false);
    }
  });
});

describe('covers', () => {
  it('only allows the known hosts and our own bucket', () => {
    for (const url of [
      steamCoverUrl('620'),
      'https://cdn.cloudflare.steamstatic.com/steam/apps/620/library_600x900.jpg',
      'https://images.igdb.com/igdb/image/upload/t_cover_big/co1.jpg',
      'https://cf.geekdo-images.com/a/pic1.jpg',
      `manual-covers/${uuid(1)}/${uuid(2)}.webp`,
    ]) {
      expect(coverUrlSchema.safeParse(url).success, url).toBe(true);
    }
    for (const url of [
      'http://images.igdb.com/a.jpg',
      'https://images.igdb.com.evil.example/a.jpg',
      'https://evil.example/https://images.igdb.com/a.jpg',
      'javascript:alert(1)',
      'manual-covers/../secret.webp',
      `manual-covers/${uuid(1)}/${uuid(2)}.svg`,
    ]) {
      expect(coverUrlSchema.safeParse(url).success, url).toBe(false);
    }
  });
});

describe('rows', () => {
  it('reads a game and defaults is_mine when the server leaves it out', () => {
    const row = omit(makeGame(), ['is_mine']);
    expect(gameSchema.parse(row).is_mine).toBe(false);
    expect(gameSchema.safeParse({ ...row, pegi_rating: 13 }).success).toBe(false);
  });
  it('needs exactly one owner per item', () => {
    expect(libraryItemSchema.safeParse(makeItem()).success).toBe(true);
    expect(libraryItemSchema.safeParse(makeItem({ owner_user_id: null, owner_group_id: GROUP })).success).toBe(true);
    expect(libraryItemSchema.safeParse(makeItem({ owner_group_id: GROUP })).success).toBe(false);
    expect(libraryItemSchema.safeParse(makeItem({ owner_user_id: null })).success).toBe(false);
  });
  it('fills the private fields that a friend does not receive', () => {
    const row = omit(makeItem(), ['notes', 'lent_to_name', 'lent_to_profile_id', 'client_updated_at']);
    expect(libraryItemSchema.parse(row)).toMatchObject({ notes: null, lent_to_name: null, client_updated_at: null });
  });
});

describe('custom games', () => {
  const id = uuid(9);
  const fields = omit(makeGame({ id, title: ' La Bolita ' }), [
    'normalized_title', 'external_ids', 'is_custom', 'is_mine', 'created_at', 'updated_at',
  ]);
  const input = { ...fields, description: '', crossplay: [{ platform_id: 'ios', platform_group_id: 1 }] };

  it('trims the title and rejects unknown fields', () => {
    expect(customGameInputSchema.parse(input).title).toBe('La Bolita');
    expect(customGameInputSchema.safeParse({ ...input, is_custom: false }).success).toBe(false);
  });
  it('rejects inverted ranges, self parents and unsafe links', () => {
    for (const bad of [
      { min_players: 5, max_players: 2 },
      { parent_game_id: id },
      { rules_pdf_url: 'javascript:alert(1)' },
      { tutorial_video_url: 'http://a.example/v' },
      { weight: 0.5 },
      { title: '  ' },
    ]) {
      expect(customGameInputSchema.safeParse({ ...input, ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
    expect(customGameInputSchema.safeParse({ ...input, min_players: 5, max_players: null }).success).toBe(true);
  });
});

describe('providers', () => {
  it('starts from an unknown game', () => {
    const board = createExternalGame({ kind: 'board', title: 'Catan', external_ids: { bgg_id: '13' } });
    expect(externalGameSchema.parse(board)).toMatchObject({ multiplayer_mode: 'physical_one_copy', max_players: null });
    expect(createExternalGame({ kind: 'video', title: 'X', external_ids: { igdb_id: '1' }, max_players: 4 }))
      .toMatchObject({ multiplayer_mode: 'single', max_players: 4 });
    expect(externalGameSchema.safeParse({ ...board, external_ids: {} }).success).toBe(false);
  });
  it('turns nonsense numbers into unknown', () => {
    expect(['4', 4.4, '0', 0, -1, 1000, 'x', '', null, undefined].map((value) => intInRange(value, 1, 999)))
      .toEqual([4, 4, null, null, null, null, null, null, null, null]);
  });
  it('limits the text sent to the translator', () => {
    expect(translateRequestSchema.safeParse({ text: 'a'.repeat(4000) }).success).toBe(true);
    expect(translateRequestSchema.safeParse({ text: 'a'.repeat(4001) }).success).toBe(false);
    expect(translateRequestSchema.safeParse({ text: '  ' }).success).toBe(false);
    expect(translateRequestSchema.safeParse({ text: 'a', target: 'FR' }).success).toBe(false);
  });
});
