import { DEFAULT_RECOMMENDER_FILTERS as DEFAULTS, tinderFilterPatchSchema } from '@gamebox/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { describeDeck, gatherRoomCandidates, listRemaining, relaxForToday } from '../src/modules/tinder/deck.ts';
import { describePatch, diffFilters, toPatch } from '../src/modules/tinder/filters.ts';
import {
  dragTransform, exitTransform, keyVote, stampOpacity, swipeVote,
} from '../src/modules/tinder/gesture.ts';
import { inviteLink, parseView, viewHash, type TinderView } from '../src/modules/tinder/view.ts';
import { AZUL, CATAN, makePool, RISK, ROOM } from './tinder-fixtures.ts';

afterEach(() => vi.unstubAllGlobals());

describe('addresses', () => {
  it.each<TinderView>([
    { name: 'home', code: '' },
    { name: 'home', code: 'ABCDEFGH23' },
    { name: 'new', mode: 'live' },
    { name: 'new', mode: 'async' },
    { name: 'new', mode: 'local' },
    { name: 'room', id: ROOM },
    { name: 'local' },
  ])('go there and back: %o', (view) => {
    expect(parseView(viewHash(view))).toEqual(view);
  });

  it.each(['#/tinder?id=otra-cosa', '#/tinder?nueva=pass_and_play', '#/tinder?sala=%3Cb%3E', '', '#/tinder?'])(
    'opens the home with anything else: %s',
    (hash) => expect(parseView(hash)).toEqual({ name: 'home', code: '' }),
  );

  it('reads a code as people type it', () => {
    expect(parseView('#/tinder?sala=%20abcdefgh23')).toEqual({ name: 'home', code: 'ABCDEFGH23' });
  });

  it('invites with a link to this same app', () => {
    vi.stubGlobal('location', { origin: 'https://gamebox.test', pathname: '/' });
    expect(inviteLink('ABCDEFGH23')).toBe('https://gamebox.test/#/tinder?sala=ABCDEFGH23');
  });
});

describe('swiping', () => {
  const WIDTH = 300;
  const drag = (dx: number, dy: number, vx = 0, vy = 0) => swipeVote({ dx, dy, vx, vy }, WIDTH);

  it('votes in three directions once the card is far enough', () => {
    expect(drag(120, 10)).toBe('yes');
    expect(drag(-120, 10)).toBe('no');
    expect(drag(10, -130)).toBe('superlike');
  });

  it('ignores a small move, and any move down', () => {
    expect(drag(60, 5)).toBeNull();
    expect(drag(5, -60)).toBeNull();
    expect(drag(0, 250)).toBeNull();
    expect(drag(0, 0)).toBeNull();
  });

  it('counts a quick flick, but not one that comes back', () => {
    expect(drag(40, 0, 0.8)).toBe('yes');
    expect(drag(-40, 0, -0.8)).toBe('no');
    expect(drag(0, -40, 0, -0.8)).toBe('superlike');
    expect(drag(60, 0, -2)).toBeNull();
    expect(drag(0, 40, 0, -2)).toBeNull();
  });

  it('shows only the stamp of the vote that would count', () => {
    expect(stampOpacity('yes', 48, 0, WIDTH)).toBeCloseTo(0.5);
    expect(stampOpacity('no', 48, 0, WIDTH)).toBe(0);
    expect(stampOpacity('superlike', 20, -300, WIDTH)).toBe(1);
    expect(stampOpacity('yes', 20, -300, WIDTH)).toBe(0);
  });

  it('only moves with transforms and takes the card out of its place', () => {
    expect(dragTransform(150, 20, WIDTH)).toBe('translate3d(150px, 20px, 0) rotate(7.00deg)');
    expect(exitTransform('yes', WIDTH)).toContain('translate3d(450px');
    expect(exitTransform('no', WIDTH)).toContain('translate3d(-450px');
    expect(exitTransform('superlike', WIDTH)).toContain('-540px');
    expect(exitTransform('veto', WIDTH)).toContain('scale(0.4)');
  });

  it('listens to the keyboard without taking over the shortcuts of the browser', () => {
    const press = (key: string, changes = {}) =>
      keyVote({ key, repeat: false, ctrlKey: false, metaKey: false, altKey: false, ...changes });
    expect(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'v', 'V'].map((key) => press(key))).toEqual([
      'no', 'yes', 'superlike', 'veto', 'veto',
    ]);
    expect(press('ArrowDown')).toBeNull();
    expect(press('ArrowLeft', { altKey: true })).toBeNull();
    expect(press('v', { ctrlKey: true })).toBeNull();
    // Holding the key down would vote the whole deck.
    expect(press('ArrowRight', { repeat: true })).toBeNull();
  });
});

describe('filter changes', () => {
  it('sends only what changes, and never the number of players', () => {
    const after = { ...DEFAULTS, playerCount: 5, maxDurationMin: 60, kinds: [...DEFAULTS.kinds] };
    expect(toPatch(after)).toEqual({ maxDurationMin: 60 });
    expect(diffFilters(after, DEFAULTS)).toEqual({ maxDurationMin: null });
    expect(toPatch(DEFAULTS)).toEqual({});
  });

  it('says in Spanish what a patch does', () => {
    expect(
      describePatch({ parentalFilter: true, maxDurationMin: 45, motivations: ['risas_caos', 'estrategia_cerebro'] }),
    ).toEqual([expect.stringMatching(/^Para .+ y .+$/), 'Con filtro parental', 'Hasta 45 min de partida']);
    expect(describePatch({})).toEqual([]);
  });

  it('has words for every filter, on and off', () => {
    const on = {
      maxDurationMin: 60, maxSetupMin: 10, motivations: ['risas_caos'], kinds: ['board'],
      parentalFilter: true, tableSpace: 'none', noiseLevel: 'quiet', maxTextDependency: 'none',
      experienceLevel: 5, includeSubscriptions: true, includeFamilyShared: true,
      includeUnofficialLocal: true, requireKnowsRules: true, onlyCompleteCopies: true,
      missingCopyPenalty: 5, showOutOfRange: true, pileOfShameMode: true, includeBuiltinParty: true,
    };
    const off = {
      maxDurationMin: null, maxSetupMin: null, motivations: [], kinds: [], parentalFilter: null,
      tableSpace: null, noiseLevel: null, maxTextDependency: null, experienceLevel: null,
      includeSubscriptions: false, includeFamilyShared: false, includeUnofficialLocal: false,
      requireKnowsRules: false, onlyCompleteCopies: false, missingCopyPenalty: 0,
      showOutOfRange: false, pileOfShameMode: false, includeBuiltinParty: false,
    };
    const count = Object.keys(tinderFilterPatchSchema.shape).length;
    for (const patch of [on, off].map((value) => tinderFilterPatchSchema.parse(value))) {
      const words = describePatch(patch);
      expect(words).toHaveLength(count);
      expect(words.join()).not.toMatch(/undefined|null|NaN/);
    }
  });
});

describe('the cards', () => {
  const candidates = gatherRoomCandidates(makePool());
  const adult = {
    id: 'a', name: 'Ana', age: null, ageTier: 'adult_18_plus' as const, experienceLevel: 5, hasLibrary: false,
  };
  const players = [adult, { ...adult, id: 'b', name: 'Berto' }];
  const filters = { ...DEFAULTS, maxDurationMin: 60 };

  it('keep the order of the room, even those that I would not get', () => {
    const cards = describeDeck([RISK, AZUL, 'unknown', CATAN], candidates, players, filters);
    expect(cards.map(({ game }) => game.title)).toEqual(['Risk', 'Azul', 'Catan']);
    expect(cards.map(({ item }) => item === null)).toEqual([true, false, false]);
  });

  it('leave when voted or vetoed, and a veto beats changing the vote', () => {
    const cards = describeDeck([CATAN, AZUL, RISK], candidates, players, DEFAULTS);
    const left = (voted: string[], vetoed: string[], reopened: string | null) =>
      listRemaining(cards, voted, vetoed, reopened).map(({ game }) => game.id);
    expect(left([CATAN], [], null)).toEqual([AZUL, RISK]);
    expect(left([CATAN, AZUL], [], CATAN)).toEqual([CATAN, RISK]);
    expect(left([CATAN], [CATAN, RISK], CATAN)).toEqual([AZUL]);
  });

  it('can be more if the group gives up something', () => {
    const relaxed = relaxForToday(filters, candidates, players, []);
    expect(relaxed?.patch).toEqual({ maxDurationMin: 240 });
    expect(relaxForToday(filters, candidates, players, [RISK])).toBeNull();
  });
});

describe('sound and vibration', () => {
  const vibrate = vi.fn();
  const started = vi.fn();
  const param = { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() };
  class FakeAudio {
    currentTime = 0;
    state = 'suspended';
    destination = {};
    resume = vi.fn(() => Promise.resolve());
    createOscillator = () => ({ frequency: param, connect: (node: object) => node, start: started, stop: vi.fn() });
    createGain = () => ({ gain: param, connect: vi.fn() });
  }
  let store: Map<string, string>;

  const load = async (reducedMotion = false, hasBeenActive = true) => {
    vi.resetModules();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });
    vi.stubGlobal('navigator', { vibrate, userActivation: { hasBeenActive } });
    vi.stubGlobal('matchMedia', () => ({ matches: reducedMotion }));
    vi.stubGlobal('AudioContext', FakeAudio);
    return (await import('../src/lib/effects.svelte.ts')).effects;
  };

  beforeEach(() => {
    store = new Map();
    vibrate.mockClear();
    started.mockClear();
  });

  it('is silent until someone turns it on, and remembers it', async () => {
    const effects = await load();
    effects.play('yes');
    expect(started).not.toHaveBeenCalled();
    effects.toggleSound();
    expect(started).toHaveBeenCalledOnce();
    expect((await load()).soundOn).toBe(true);
  });

  it('vibrates when it may', async () => {
    (await load()).play('veto');
    expect(vibrate).toHaveBeenCalledOnce();
    (await load(true)).play('veto');
    (await load(false, false)).play('veto');
    expect(vibrate).toHaveBeenCalledOnce();
  });

  it('never fails without audio, vibration or storage', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const effects = await load();
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('localStorage', undefined);
    vi.stubGlobal('AudioContext', undefined);
    effects.toggleSound();
    expect(() => effects.play('match')).not.toThrow();
    expect(warn).toHaveBeenCalled();
  });
});
