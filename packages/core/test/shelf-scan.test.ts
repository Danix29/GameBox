import { describe, expect, it } from 'vitest';
import { bggSearchResultSchema, createExternalGame, proxyErrorSchema, type ExternalGame } from '../src/index.ts';
import {
  chooseGame,
  createShelfIndex,
  parseDetections,
  placeItem,
  rankMatches,
  resolveDetection,
  SCAN_DETECTIONS_MAX,
  shelfScanResponseSchema,
  titleSimilarity,
  withMatches,
  type ShelfScanDetection,
} from '../src/shelf-scan.ts';
import { makeGame, makeItem, uuid } from './fixtures.ts';

const seen = (changes: Partial<ShelfScanDetection> = {}): ShelfScanDetection => ({
  title: 'Catan', kind: 'board', confidence: 'high', ...changes,
});
const game = (title: string, id: string, changes: Partial<ExternalGame> = {}): ExternalGame =>
  createExternalGame({ kind: 'board', title, external_ids: { bgg_id: id }, ...changes });

describe('parseDetections', () => {
  it('reads what the model saw', () => {
    expect(parseDetections({ games: [{ title: ' Hades ', kind: 'video', platformHint: 'switch', confidence: 'medium', notes: 'lomo' }] })).toEqual([
      { title: 'Hades', kind: 'video', platformHint: 'switch', confidence: 'medium', notes: 'lomo' },
    ]);
    expect(parseDetections({ games: [] })).toEqual([]);
  });
  it.each([null, 'x', [], {}, { games: 'x' }])('%j is no answer', (answer) => {
    expect(parseDetections(answer)).toBeNull();
  });
  it('drops what is not a game and keeps hostile text as harmless text', () => {
    const result = parseDetections({
      games: [
        5, null, { title: '', kind: 'board', confidence: 'high' }, { title: 'X', kind: 'book', confidence: 'high' },
        { title: '<img src=x onerror=alert(1)>\u202E\u0000 Azul', kind: 'board', confidence: 'sure', platformHint: 'nes', notes: ' ' },
        { title: 'y'.repeat(500), kind: 'board', confidence: 'low', notes: 7 },
      ],
    });
    expect(result?.[0]).toEqual({ title: 'img src=x onerror=alert(1) Azul', kind: 'board', confidence: 'low' });
    expect(result?.[1]?.title).toHaveLength(120);
    expect(result).toHaveLength(2);
  });
  it('counts a box once, with the best look at it', () => {
    const games = [seen({ confidence: 'low' }), seen({ title: 'CATÁN' }), seen({ confidence: 'medium' })];
    expect(parseDetections({ games })).toEqual([seen({ title: 'CATÁN' })]);
    expect(parseDetections({ games: ['ps4', 'ps5'].map((platformHint) => ({ ...seen({ kind: 'video' }), platformHint })) })).toHaveLength(2);
  });
  it('has a maximum', () => {
    const games = Array.from({ length: 300 }, (_, i) => seen({ title: `Juego ${i}` }));
    const detections = parseDetections({ games }) ?? [];
    expect(detections).toHaveLength(SCAN_DETECTIONS_MAX);
    expect(shelfScanResponseSchema.safeParse({ detections, usage: { used: 1, limit: 15 } }).success).toBe(true);
  });
});

describe('matching titles', () => {
  it('measures by shared words', () => {
    expect(titleSimilarity('CATÁN', 'Catan')).toBe(1);
    expect(titleSimilarity('Brass Birmingham', 'Brass: Lancashire')).toBe(0.5);
    expect(titleSimilarity('a b', 'b a')).toBe(0.99);
    expect(titleSimilarity('Azul', 'Catan')).toBe(0);
  });
  it('puts the same title first and base games before expansions', () => {
    const found = [
      { title: 'Catan: Seafarers', isExpansion: true }, { title: 'Catan', isExpansion: true }, { title: 'Catan' }, { title: 'Catan Junior' },
    ];
    expect(rankMatches('Catan', found).map(({ title, isExpansion }) => `${title}${isExpansion ? '*' : ''}`)).toEqual([
      'Catan', 'Catan*', 'Catan Junior', 'Catan: Seafarers*',
    ]);
  });
});

describe('against the library', () => {
  const board = makeGame({ id: uuid(1), title: 'Catan', external_ids: { bgg_id: '13' } });
  const zelda = makeGame({ id: uuid(2), title: 'Zelda', kind: 'video', external_ids: {} });
  const gone = makeGame({ id: uuid(3), title: 'Azul', external_ids: { bgg_id: '7' } });
  const shelf = createShelfIndex([
    { item: makeItem({ game_id: board.id, platform_id: 'physical_board' }), game: board },
    { item: makeItem({ game_id: zelda.id, platform_id: 'nintendo_switch' }), game: zelda },
    { item: makeItem({ game_id: zelda.id, platform_id: 'ps4' }), game: zelda },
    { item: makeItem({ game_id: gone.id, deleted_at: '2026-12-22T10:00:00+00:00' }), game: gone },
    { item: makeItem({ game_id: gone.id, status: 'wishlist' }), game: gone },
  ]);

  it('marks what is new and seen clearly', () => {
    expect(resolveDetection(seen({ title: 'Azul' }), 'k', shelf)).toMatchObject({
      key: 'k', title: 'Azul', platformId: 'physical_board', game: null, alreadyOwned: false, isSelected: true,
    });
    expect(resolveDetection(seen({ title: 'Azul', confidence: 'medium' }), 'k', shelf).isSelected).toBe(false);
  });
  it('leaves out what is already there', () => {
    expect(resolveDetection(seen({ title: 'CATÁN' }), 'k', shelf)).toMatchObject({ alreadyOwned: true, isSelected: false });
  });
  it('tells consoles apart, unless nobody knows which one it is', () => {
    const video = (platformHint?: ShelfScanDetection['platformHint']) =>
      resolveDetection(seen({ title: 'Zelda', kind: 'video', ...(platformHint && { platformHint }) }), 'k', shelf);
    expect(video('switch')).toMatchObject({ platformId: 'nintendo_switch', alreadyOwned: true });
    expect(video('ps5')).toMatchObject({ platformId: 'ps5', alreadyOwned: false, isSelected: true });
    expect(video('pc')).toMatchObject({ platformId: 'other', alreadyOwned: true });
    expect(video()).toMatchObject({ platformId: 'other', alreadyOwned: true });
    expect(placeItem(video(), shelf, { platformId: 'xbox' })).toMatchObject({ platformId: 'xbox', alreadyOwned: false, isSelected: true });
    expect(placeItem(video('ps5'), shelf, { platformId: 'ps4' })).toMatchObject({ alreadyOwned: true, isSelected: false });
  });
  it('respects what the person marked while the answer is the same', () => {
    const item = resolveDetection(seen({ title: 'Azul' }), 'k', shelf);
    expect(placeItem({ ...item, isSelected: false }, shelf).isSelected).toBe(false);
    const extraCopy = { ...resolveDetection(seen(), 'k', shelf), isSelected: true };
    expect(placeItem(extraCopy, shelf)).toMatchObject({ alreadyOwned: true, isSelected: true });
    expect(placeItem({ ...extraCopy, detection: seen({ confidence: 'low' }) }, createShelfIndex([]))).toMatchObject({ alreadyOwned: false, isSelected: false });
  });
  it('recognises a game by its id when the box has another name', () => {
    const item = resolveDetection(seen({ title: 'Los colonos de Catan' }), 'k', shelf);
    expect(item.isSelected).toBe(true);
    expect(withMatches(item, [game('Los colonos de Catan', '13')], shelf)).toMatchObject({ alreadyOwned: true, isSelected: false });
  });
  it('chooses the likely match and keeps the rest at hand', () => {
    const item = resolveDetection(seen({ title: 'Brass Birmingham', confidence: 'medium' }), 'k', shelf);
    const birmingham = game('Brass: Birmingham', '2');
    const found = withMatches(item, [game('Brass: Lancashire', '1'), birmingham], shelf);
    expect(found).toMatchObject({ title: 'Brass: Birmingham', game: birmingham, isSelected: false });
    expect(found.alternatives.map(({ title }) => title)).toEqual(['Brass: Lancashire']);
    expect(withMatches(item, [], shelf)).toMatchObject({ game: null, alternatives: [] });
    const unlike = withMatches(item, [game('Wingspan', '3')], shelf);
    expect(unlike).toMatchObject({ game: null, title: 'Brass Birmingham' });
    expect(unlike.alternatives).toHaveLength(1);
  });
  it('does what the person says', () => {
    const [one, two] = [game('Brass: Lancashire', '1'), game('Brass: Birmingham', '2')];
    const item = withMatches(resolveDetection(seen({ title: 'Brass', confidence: 'low' }), 'k', shelf), [one, two], shelf);
    const chosen = chooseGame(item, two, shelf);
    expect(chosen).toMatchObject({ title: 'Brass: Birmingham', game: two, isSelected: true });
    expect(chosen.alternatives).toEqual([one]);
    const none = chooseGame(chosen, null, shelf);
    expect(none).toMatchObject({ title: 'Brass', game: null, isSelected: true });
    expect(none.alternatives).toEqual([two, one]);
    expect(chooseGame(item, game('Catan', '13'), shelf)).toMatchObject({ alreadyOwned: true, isSelected: false });
  });
});

describe('contracts with the proxy', () => {
  it('accepts search results and limits', () => {
    expect(bggSearchResultSchema.safeParse({ provider: 'bgg', results: [{ bggId: '13', title: 'Catan', year: 1995, isExpansion: false }] }).success).toBe(true);
    expect(proxyErrorSchema.parse({ code: 'SOFT_LIMIT_REACHED', canBypass: true, used: 15, limit: 15 }).canBypass).toBe(true);
  });
});
