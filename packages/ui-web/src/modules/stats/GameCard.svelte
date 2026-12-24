<script lang="ts">
  import type { PlayedGame, PlayerRating, PlaySession } from '@gamebox/core';
  import { WEIGHT_LABELS } from './labels.ts';
  import { formatMinutes } from '../../lib/labels.ts';
  import { summarizeGame } from './summary.ts';
  import { formatDate, formatNumber } from '../../lib/formats.ts';
  import { matchFacts } from '../../lib/match-facts.ts';

  const {
    game,
    sessions,
    ratings,
  }: { game: PlayedGame; sessions: readonly PlaySession[]; ratings: readonly PlayerRating[] } =
    $props();

  const summary = $derived(summarizeGame(sessions, ratings, game.id));
  const matches = $derived(sessions.filter(({ game_id }) => game_id === game.id));
  const { record } = $derived(matchFacts(matches));
  const facts = $derived(
    [
      ['Partidas', String(summary.plays)],
      ['La última', matches[0] && formatDate(matches[0].played_at, 'full')],
      ['Récord', record && `${formatNumber(record.score)}, de ${record.name}`],
      ['Suele durar', summary.avgMinutes !== null && formatMinutes(summary.avgMinutes)],
      ['Gusta', summary.avgFun !== null && `${formatNumber(summary.avgFun)} de 5`],
      ['Os parece', summary.avgWeight !== null && WEIGHT_LABELS[Math.round(summary.avgWeight) - 1]],
    ].flatMap(([label, value]) => (label && value ? [{ label, value }] : [])),
  );
</script>

<section class="panel grid gap-4" aria-labelledby="game-card-title">
  <h2 id="game-card-title">{game.title}</h2>
  <dl class="flex flex-wrap gap-x-8 gap-y-2">
    {#each facts as { label, value } (label)}
      <div><dt class="hint">{label}</dt><dd class="text-xl font-semibold">{value}</dd></div>
    {/each}
  </dl>
  {#if summary.ranking.length > 1}
    <div>
      <h3 class="mb-1">Clasificación</h3>
      <ol class="grid gap-1">
        {#each summary.ranking as { profileId, name, elo, gamesPlayed, wins }, index (profileId)}
          <li class="flex items-baseline gap-3 tabular-nums">
            <span class="w-5 flex-none text-right text-muted">{index + 1}</span>
            <span class="min-w-0 flex-1 break-words">{name}</span>
            <span class="hint">{wins} de {gamesPlayed}</span>
            <span class="font-semibold">{elo}</span>
          </li>
        {/each}
      </ol>
    </div>
  {/if}
</section>
