import { describe, expect, it } from 'vitest';
import {
  achievementInputSchema,
  achievementRuleSchema,
  evaluateAchievements,
  type AchievementMetrics,
  type AchievementRule,
} from '../src/index.ts';
import { uuid } from './fixtures.ts';

const atLeast = (value: number, metric: keyof AchievementMetrics = 'total_plays'): AchievementRule => ({
  metric,
  op: '>=',
  value,
});
const evaluate = (rule: AchievementRule, metrics: Partial<AchievementMetrics> = {}, unlocked: string[] = []) => {
  const result = evaluateAchievements([{ id: 'x', rule }], { metrics, unlockedIds: new Set(unlocked) });
  return { unlocked: result.unlocked, progress: result.progress.get('x') };
};

describe('achievementRuleSchema', () => {
  it.each<[string, unknown]>([
    ['a condition', atLeast(3)],
    ['the three operators', { all: [atLeast(1), { metric: 'game_wins', op: '==', value: 0 }, { metric: 'coop_wins', op: '<=', value: 9 }] }],
    ['two levels of groups', { any: [{ all: [atLeast(1)] }, atLeast(2)] }],
  ])('accepts %s', (_, rule) => {
    expect(achievementRuleSchema.parse(rule)).toEqual(rule);
  });

  it.each<[string, unknown]>([
    ['another metric', { ...atLeast(1), metric: 'constructor' }],
    ['another operator', { ...atLeast(1), op: '>' }],
    ['a negative number', atLeast(-1)],
    ['decimals', atLeast(1.5)],
    ['a huge number', atLeast(1_000_000)],
    ['text as a number', { ...atLeast(1), value: '1' }],
    ['extra keys', { ...atLeast(1), code: 'alert(1)' }],
    ['both groups at once', { all: [atLeast(1)], any: [atLeast(1)] }],
    ['an empty group', { all: [] }],
    ['too many conditions', { any: Array.from({ length: 6 }, () => atLeast(1)) }],
    ['too much depth', { all: [{ all: [{ all: [atLeast(1)] }] }] }],
    ['nothing', {}],
    ['a string', 'total_plays >= 1'],
    ['null', null],
  ])('refuses %s', (_, rule) => {
    expect(achievementRuleSchema.safeParse(rule).success).toBe(false);
  });
});

describe('achievementInputSchema', () => {
  const input = {
    title: ' Fan ',
    description: 'Cinco partidas',
    icon: '⭐',
    tier: 'gold',
    game_id: uuid(1),
    group_id: null,
    rule_json: atLeast(5, 'game_plays'),
  };
  it('needs a game or a group', () => {
    expect(achievementInputSchema.parse(input).title).toBe('Fan');
    expect(achievementInputSchema.safeParse({ ...input, game_id: null }).success).toBe(false);
    expect(achievementInputSchema.safeParse({ ...input, game_id: null, group_id: uuid(2) }).success).toBe(true);
  });
});

describe('evaluateAchievements', () => {
  it('unlocks what is fulfilled and says how far the rest are', () => {
    expect(evaluate(atLeast(4), { total_plays: 4 })).toEqual({ unlocked: ['x'], progress: undefined });
    expect(evaluate(atLeast(4), { total_plays: 3 })).toEqual({
      unlocked: [],
      progress: { current: 3, target: 4, percent: 75 },
    });
    expect(evaluate(atLeast(4)).progress).toEqual({ current: 0, target: 4, percent: 0 });
  });

  it('never says 100 % before it is done', () => {
    expect(evaluate(atLeast(1000), { total_plays: 999 }).progress?.percent).toBe(99);
  });

  it('leaves alone what is already won', () => {
    expect(evaluate(atLeast(1), { total_plays: 5 }, ['x'])).toEqual({ unlocked: [], progress: undefined });
    expect(evaluate(atLeast(9), { total_plays: 5 }, ['x'])).toEqual({ unlocked: [], progress: undefined });
  });

  it('compares with == and <=', () => {
    const exactly: AchievementRule = { metric: 'game_wins', op: '==', value: 2 };
    expect(evaluate(exactly, { game_wins: 2 }).unlocked).toEqual(['x']);
    expect(evaluate(exactly, { game_wins: 1 }).progress?.percent).toBe(50);
    expect(evaluate(exactly, { game_wins: 3 }).progress?.percent).toBe(0);
    const few: AchievementRule = { metric: 'game_wins', op: '<=', value: 2 };
    expect(evaluate(few, { game_wins: 2 }).unlocked).toEqual(['x']);
    expect(evaluate(few, { game_wins: 3 }).progress).toEqual({ current: 3, target: 2, percent: 0 });
  });

  it('asks for every condition with all, and counts the ones done', () => {
    const rule: AchievementRule = { all: [atLeast(10), atLeast(2, 'game_wins')] };
    expect(evaluate(rule, { total_plays: 10, game_wins: 2 }).unlocked).toEqual(['x']);
    expect(evaluate(rule, { total_plays: 10, game_wins: 1 }).progress).toEqual({
      current: 1,
      target: 2,
      percent: 75,
    });
  });

  it('asks for one condition with any, and shows the closest', () => {
    const rule: AchievementRule = { any: [atLeast(10), atLeast(4, 'game_wins'), atLeast(9, 'coop_wins')] };
    expect(evaluate(rule, { game_wins: 4 }).unlocked).toEqual(['x']);
    expect(evaluate(rule, { total_plays: 1, game_wins: 2 }).progress).toEqual({
      current: 2,
      target: 4,
      percent: 50,
    });
  });

  it('uses the figures of its own game when it has them', () => {
    const { unlocked, progress } = evaluateAchievements(
      [
        { id: 'own', rule: atLeast(3, 'game_plays'), metrics: { game_plays: 1 } },
        { id: 'general', rule: atLeast(3, 'game_plays'), metrics: null },
      ],
      { metrics: { game_plays: 8 }, unlockedIds: new Set() },
    );
    expect(unlocked).toEqual(['general']);
    expect(progress.get('own')?.current).toBe(1);
  });
});
