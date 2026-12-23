<script lang="ts">
  import type { Bracket, TournamentMatch } from '@gamebox/core/hangouts/tournament';

  const { bracket, onpick }: { bracket: Bracket; onpick: (match: TournamentMatch) => void } = $props();

  const rounds = $derived(
    Array.from({ length: bracket.matches.at(-1)?.round ?? 0 }, (_, index) => bracket.matches.filter(({ round }) => round === index + 1)),
  );
  const nameOf = (id: string | null) => bracket.players.find((player) => player.id === id)?.name;
  const titleOf = (matches: number) =>
    ({ 1: 'Final', 2: 'Semifinales', 4: 'Cuartos', 8: 'Octavos', 16: 'Dieciseisavos' })[matches] ?? 'Primera ronda';
</script>

{#snippet side(match: TournamentMatch, id: string | null, score: number | null)}
  <span class={['side', { 'is-winner': id !== null && match.winner === id, 'is-out': match.winner !== null && match.winner !== id }]}>
    <span class="min-w-0 flex-1 truncate">{nameOf(id) ?? (match.round === 1 && match.winner ? 'Pasa sin jugar' : 'Por decidir')}</span>
    <strong class="tabular-nums">{score ?? ''}</strong>
  </span>
{/snippet}

<!-- Wider than a phone on purpose: it scrolls inside its own frame. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="overflow-x-auto pb-3" tabindex="0" role="region" aria-label="Cuadro">
  <div class="bracket">
    {#each rounds as matches, index (index)}
      <section class="round">
        <h3 class="text-base">{titleOf(matches.length)}</h3>
        <ol class="matches">
          {#each matches as match (match.id)}
            <li class={['slot', { 'has-next': index < rounds.length - 1, 'has-previous': index > 0 }]}>
              <button type="button" class="match" disabled={match.home === null || match.away === null} onclick={() => onpick(match)}>
                {@render side(match, match.home, match.home_score)}
                {@render side(match, match.away, match.away_score)}
              </button>
            </li>
          {/each}
        </ol>
      </section>
    {/each}
  </div>
</div>

<style>
  .bracket {
    display: flex;
    gap: 2rem;
    width: max-content;
  }

  .round {
    display: grid;
    grid-template-rows: auto 1fr;
    gap: 0.75rem;
    width: 13rem;
  }

  .matches {
    display: flex;
    flex-direction: column;
  }

  /* Each one takes the room of the two it comes from, so the lines always meet. */
  .slot {
    position: relative;
    display: grid;
    flex: 1;
    align-items: center;
    padding-block: 0.375rem;
  }

  .has-next::after {
    content: '';
    position: absolute;
    right: -1rem;
    width: 1rem;
    height: 50%;
    border-right: 1px solid var(--edge);
  }

  .has-next:nth-child(odd)::after {
    top: 50%;
    border-top: 1px solid var(--edge);
  }

  .has-next:nth-child(even)::after {
    bottom: 50%;
    border-bottom: 1px solid var(--edge);
  }

  .has-previous::before {
    content: '';
    position: absolute;
    left: -1rem;
    width: 1rem;
    border-top: 1px solid var(--edge);
  }

  .match {
    display: grid;
    width: 100%;
    overflow: hidden;
    border: 1px solid var(--edge);
    border-radius: var(--radius);
    background: var(--surface);
    text-align: left;
    cursor: pointer;
  }

  .match:disabled {
    cursor: default;
  }

  .side {
    display: flex;
    gap: 0.5rem;
    min-height: 2.25rem;
    align-items: center;
    padding-inline: 0.75rem;
  }

  .side + .side {
    border-top: 1px solid var(--edge);
  }

  .is-winner {
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 700;
  }

  .is-out {
    color: var(--muted);
  }
</style>
