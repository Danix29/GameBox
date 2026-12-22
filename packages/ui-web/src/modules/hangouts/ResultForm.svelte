<script lang="ts">
  import type { Bracket, TournamentMatch } from '@gamebox/core/hangouts/tournament';
  import Chip from '../../lib/components/Chip.svelte';

  const {
    bracket,
    match,
    onsave,
  }: {
    bracket: Bracket;
    match: TournamentMatch;
    onsave: (home: number | null, away: number | null, winner: string | null) => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  let home = $state<number | null>(match.home_score);
  // svelte-ignore state_referenced_locally
  let away = $state<number | null>(match.away_score);
  // svelte-ignore state_referenced_locally
  let winner = $state<string | null>(match.winner);

  const nameOf = (id: string | null) => bracket.players.find((player) => player.id === id)?.name ?? '';
  const needsWinner = $derived(bracket.format === 'knockout' && home !== null && home === away);
</script>

<form
  class="grid gap-5"
  onsubmit={(event) => {
    event.preventDefault();
    if (home !== null && away !== null) onsave(home, away, needsWinner ? winner : null);
  }}
>
  <div class="grid grid-cols-2 gap-4">
    <label class="field"><span class="truncate">{nameOf(match.home)}</span><input class="input text-center text-2xl" type="number" inputmode="numeric" min="0" max="9999" step="1" bind:value={home} required /></label>
    <label class="field"><span class="truncate">{nameOf(match.away)}</span><input class="input text-center text-2xl" type="number" inputmode="numeric" min="0" max="9999" step="1" bind:value={away} required /></label>
  </div>
  {#if needsWinner}
    <div role="group" aria-label="Quién pasa">
      <p class="mb-2 font-semibold">Con empate, ¿quién pasa?</p>
      <div class="flex flex-wrap gap-2">
        {#each [match.home, match.away] as id (id)}<Chip pressed={winner === id} onclick={() => (winner = id)}>{nameOf(id)}</Chip>{/each}
      </div>
    </div>
  {/if}
  <div class="flex flex-wrap gap-3">
    <button class="btn" disabled={needsWinner && winner === null}>Guardar resultado</button>
    {#if match.home_score !== null}<button type="button" class="btn btn-quiet" onclick={() => onsave(null, null, null)}>Borrar resultado</button>{/if}
  </div>
</form>
