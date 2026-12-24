<script lang="ts">
  import type { RecommendationResult } from '@gamebox/core';
  import Cover from '../../lib/components/Cover.svelte';
  import { formatNumber } from '../../lib/formats.ts';
  import { formatMinutes, playersLabel } from '../../lib/labels.ts';
  import { library } from '../../lib/library.svelte.ts';
  import { gameHash } from '../../lib/game-link.ts';
  import { openPlayForm, toPlayedGame, type PlayDraft } from '../../lib/play-draft.ts';
  import { playNowHash } from '../../lib/shelf.ts';
  import { explainWarning } from './explain.ts';
  import ResultNotes from './ResultNotes.svelte';

  const {
    result,
    people,
    isDetailed,
    onskip,
  }: {
    result: RecommendationResult;
    people: NonNullable<PlayDraft['players']>;
    isDetailed: boolean;
    onskip: () => void;
  } = $props();
  let isOpen = $state(false);
  const { game, specs } = $derived(result);
  const playNow = $derived(playNowHash(game));
  const facts = $derived(
    [
      playersLabel(specs.min_players, specs.max_players),
      specs.duration_min && formatMinutes(specs.duration_min),
      isDetailed && specs.weight && `Dificultad ${formatNumber(specs.weight)} de 5`,
    ].filter(Boolean),
  );
  const warning = $derived(result.warnings[0]);
</script>

<details bind:open={isOpen}>
  <summary>
    <span class="cover"><Cover {game} /></span>
    <span class="min-w-0">
      <strong>{game.title}</strong>
      <span class="hint block">{facts.join(', ')}</span>
      {#if warning}
        <span class="warning">{explainWarning(warning, (id) => library.platformName(id))}</span>
      {/if}
      <i class={{ 'is-out': result.isOutOfRange }} style:transform="scaleX({result.score / 100})"></i>
    </span>
    <b class={['data', { 'text-muted': result.isOutOfRange }]}>{result.score}<span class="sr-only"> % de afinidad</span></b>
  </summary>
  {#if isOpen}<div class="grid gap-3 pb-4">
    <ResultNotes {result} {isDetailed} />
    <div class="flex flex-wrap gap-3">
      {#if playNow}
        <a class="btn" href={playNow} aria-label="Jugar ahora a {game.title}">Jugar ahora</a>
      {:else}
        <button type="button" class="btn" aria-label="Apuntar partida de {game.title}" onclick={() => void openPlayForm({ game: toPlayedGame(game), players: people })}>
          Apuntar partida
        </button>
      {/if}
      {#if library.shelved.has(game.id)}
        <a class="btn btn-quiet" href={gameHash(game.id)} aria-label="Ver la ficha de {game.title}">Ver ficha</a>
      {/if}
      <button type="button" class="btn btn-quiet" aria-label="Hoy no me apetece {game.title}" onclick={onskip}>Hoy no</button>
    </div>
  </div>{/if}
</details>

<style>
  details {
    /* Skips the work of rows that are off screen. */
    content-visibility: auto;
    contain-intrinsic-size: auto 5rem;
  }

  summary {
    display: grid;
    grid-template-columns: 3.75rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.875rem;
    padding-block: 0.625rem;
    cursor: pointer;
    list-style: none;
  }

  summary::-webkit-details-marker {
    display: none;
  }

  summary:focus-visible {
    outline-offset: -3px;
  }

  .cover {
    --cover-ratio: 1;
    font-size: 0.625rem;
  }

  strong {
    display: block;
    font-weight: 600;
    line-height: 1.2;
    overflow-wrap: anywhere;
  }

  .warning {
    display: block;
    color: var(--danger);
    font-size: 0.875rem;
  }

  i {
    display: block;
    height: 4px;
    margin-top: 0.375rem;
    background: var(--accent-text);
    transform-origin: left;
  }

  i.is-out {
    background: var(--edge);
  }

  b {
    font-size: 1.375rem;
  }
</style>
