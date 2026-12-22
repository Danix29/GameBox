import type { TinderVoteKind } from './tinder-types.ts';

export const SUPERLIKE_WEIGHT = 2;

export interface VoteTally {
  votedCount: number;
  yesCount: number;
  superlikeCount: number;
  vetoCount: number;
  /** One point per yes and two per super-like. */
  weightedScore: number;
}

export interface VoteEvaluation extends VoteTally {
  isVetoed: boolean;
  isMatched: boolean;
}

export const weightedScore = (votes: Pick<VoteTally, 'yesCount' | 'superlikeCount'>): number =>
  votes.yesCount + votes.superlikeCount * SUPERLIKE_WEIGHT;

/** How many people have to want a game. Mirrors private.settle_tinder_room(). */
export const votesNeeded = (totalParticipants: number, thresholdPct: number): number =>
  Math.ceil((totalParticipants * thresholdPct) / 100);

/** The votes for one game, at most one per person. A single veto is enough to rule it out. */
export function evaluateGameVotes(
  votes: readonly { vote: TinderVoteKind }[],
  totalParticipants: number,
  thresholdPct: number,
): VoteEvaluation {
  const count = (kind: TinderVoteKind) => votes.filter(({ vote }) => vote === kind).length;
  const yesCount = count('yes');
  const superlikeCount = count('superlike');
  const vetoCount = count('veto');
  const isVetoed = vetoCount > 0;
  return {
    votedCount: votes.length,
    yesCount,
    superlikeCount,
    vetoCount,
    weightedScore: weightedScore({ yesCount, superlikeCount }),
    isVetoed,
    isMatched:
      !isVetoed &&
      totalParticipants > 0 &&
      yesCount + superlikeCount >= votesNeeded(totalParticipants, thresholdPct),
  };
}

export interface RankedGame {
  gameId: string;
  weightedScore: number;
  yesCount: number;
  superlikeCount: number;
}

type GameVotes = Pick<VoteTally, 'yesCount' | 'superlikeCount' | 'vetoCount'>;

/**
 * Best games without a veto: points first, then super-likes, then the order of the deck, so
 * every phone shows the same list. Games that nobody wanted fill the last places.
 */
export function rankTopCandidates(
  deckIds: readonly string[],
  votesByGame: ReadonlyMap<string, GameVotes>,
  limit = 3,
): RankedGame[] {
  return deckIds
    .flatMap((gameId, position) => {
      const { yesCount, superlikeCount, vetoCount } = votesByGame.get(gameId) ?? {
        yesCount: 0,
        superlikeCount: 0,
        vetoCount: 0,
      };
      if (vetoCount > 0) return [];
      const points = weightedScore({ yesCount, superlikeCount });
      return [{ position, game: { gameId, weightedScore: points, yesCount, superlikeCount } }];
    })
    .sort(
      (a, b) =>
        b.game.weightedScore - a.game.weightedScore ||
        b.game.superlikeCount - a.game.superlikeCount ||
        a.position - b.position,
    )
    .slice(0, limit)
    .map(({ game }) => game);
}

export type ProposalOutcome = 'open' | 'accepted' | 'rejected';

/** Strict majority: half is not enough. */
export const majorityNeeded = (totalRealVoters: number): number =>
  Math.floor(totalRealVoters / 2) + 1;

/** Mirrors private.resolve_tinder_proposal(). Only people with an account count. */
export function evaluateProposalMajority(
  votes: readonly { approve: boolean }[],
  totalRealVoters: number,
): ProposalOutcome {
  const approvals = votes.filter(({ approve }) => approve).length;
  const rejections = votes.length - approvals;
  const needed = majorityNeeded(totalRealVoters);
  if (approvals >= needed) return 'accepted';
  return totalRealVoters - rejections < needed ? 'rejected' : 'open';
}
