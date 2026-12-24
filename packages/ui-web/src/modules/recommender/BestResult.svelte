<script lang="ts">
  import type { RecommendationResult } from '@gamebox/core';
  import Cover from '../../lib/components/Cover.svelte';
  import { openPlayForm, toPlayedGame, type PlayDraft } from '../../lib/play-draft.ts';
  import { gameHash } from '../../lib/game-link.ts';
  import { library } from '../../lib/library.svelte.ts';
  import { formatNumber } from '../../lib/formats.ts';
  import { formatMinutes, playersLabel } from '../../lib/labels.ts';
  import { share } from '../../lib/share.ts';
  import { playNowHash } from '../../lib/shelf.ts';
  import { shortRange } from './explain.ts';
  import ResultNotes from './ResultNotes.svelte';

  const {
    result,
    players,
    people,
    isDetailed,
    canDecide,
    ondecide,
    onskip,
    onpeople,
  }: {
    result: RecommendationResult;
    players: number;
    /** Those with a name. */
    people: NonNullable<PlayDraft['players']>;
    isDetailed: boolean;
    canDecide: boolean;
    ondecide: () => void;
    onskip: () => void;
    /** Missing where the questions are already on the screen. */
    onpeople?: (() => void) | undefined;
  } = $props();

  const FACES_MAX = 4;
  const { game, specs } = $derived(result);
  const playNow = $derived(playNowHash(game));
  const lead = $derived(result.reasons[0]?.message);
  const propose = () =>
    void share({
      title: game.title,
      text: `¿Jugamos hoy a ${game.title}? ${[
        playersLabel(specs.min_players, specs.max_players),
        specs.duration_min && formatMinutes(specs.duration_min),
      ].filter(Boolean).join(', ')}`.trim(),
    });
  const facts = $derived([
    ['Jugadores', shortRange(specs.min_players, specs.max_players)],
    ['Minutos', specs.duration_min === null ? null : formatNumber(specs.duration_min)],
    ['Dificultad', specs.weight === null ? null : formatNumber(specs.weight, 'rounded')],
  ] as const);
</script>

{#snippet table()}
  <span class="faces" aria-hidden="true">
    {#each people.slice(0, FACES_MAX) as { id, name } (id)}<i>{[...name][0]?.toUpperCase()}</i>{/each}
    {#if players > Math.min(people.length, FACES_MAX)}<i>+{players - Math.min(people.length, FACES_MAX)}</i>{/if}
  </span>
  <span class="self-end">
    <strong>{players === 1 ? 'Juegas tú' : `Jugáis ${players}`}</strong>
    {#if onpeople}<small>Cambiar</small>{/if}
  </span>
{/snippet}

<article class="best">
  <div class="cover"><Cover {game} /></div>
  <div class="text">
    <h2>{game.title}</h2>
    {#if lead}<p class="lead">{lead}</p>{/if}
    {#if playNow}
      <a class="btn main" href={playNow}>Jugar ahora</a>
    {:else}
      <button type="button" class="btn main" onclick={() => void openPlayForm({ game: toPlayedGame(game), players: people })}>
        Apuntar partida
      </button>
    {/if}
    <div class="more">
      <button type="button" onclick={propose}>Proponerlo</button>
      {#if library.shelved.has(game.id)}<a href={gameHash(game.id)}>Ver ficha</a>{/if}
      <button type="button" onclick={onskip}>Hoy no</button>
    </div>
  </div>

  <div class="tiles">
    <p class={['tile score', { 'is-out': result.isOutOfRange }]}>
      <b>{result.score}</b><span>% de afinidad</span>
    </p>
    <dl class="tile facts">
      {#each facts as [label, value] (label)}
        <div><dt>{label}</dt><dd class="data">{value ?? '?'}</dd></div>
      {/each}
    </dl>
    {#if onpeople}
      <button type="button" class="tile" onclick={onpeople}>{@render table()}</button>
    {:else}
      <div class="tile">{@render table()}</div>
    {/if}
    {#if canDecide}
      <button type="button" class="tile" onclick={ondecide}>
        <span class="self-end"><strong>¿No os decidís?</strong><small>Ruleta o descarte</small></span>
      </button>
    {:else}
      <a class="tile" href="#/tinder">
        <span class="self-end"><strong>¿No hay acuerdo?</strong><small>Votad con cartas</small></span>
      </a>
    {/if}
  </div>

  <div class="notes empty:hidden"><ResultNotes {result} {isDetailed} skip={1} /></div>
</article>

<style>
  .more {
    display: flex;
    flex-wrap: wrap;
    gap: 0 1.25rem;
  }

  .more > * {
    display: inline-flex;
    align-items: center;
    min-height: 2.75rem;
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 4px;
    cursor: pointer;
  }

  .best {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1.125rem;
  }

  /* From edge to edge of the phone, and low enough to leave the main button in sight. */
  .cover {
    --cover-ratio: 1 / 0.82;
    margin-inline: -1.25rem;
    font-size: 1.5rem;
  }

  .text {
    display: grid;
    gap: 0.875rem;
  }

  h2 {
    /* Large letters on a small phone would break a long word. */
    font-size: min(2.75rem, 11vw);
    line-height: 0.98;
    letter-spacing: -0.04em;
    overflow-wrap: anywhere;
  }

  .lead {
    font-size: 1.1875rem;
    line-height: 1.35;
    text-wrap: pretty;
  }

  .main {
    min-height: 3.375rem;
    font-size: 1.0625rem;
  }

  .tiles {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }

  .tile {
    display: grid;
    align-content: space-between;
    gap: 0.75rem;
    min-height: 8.5rem;
    padding: 1rem;
    border-radius: var(--radius);
    background: var(--surface);
    text-align: left;
  }

  :is(button, a).tile {
    cursor: pointer;
    transition: transform 220ms var(--ease-out);
  }

  :is(button, a).tile:active {
    transform: scale(0.985);
  }

  .tile strong {
    display: block;
    font-size: 1.1875rem;
    font-weight: 600;
    line-height: 1.1;
  }

  .tile small {
    color: var(--muted);
    font-size: 0.9375rem;
  }

  .score {
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 600;
  }

  .score.is-out {
    background: var(--surface);
    color: var(--muted);
  }

  .score b {
    font-size: 4.5rem;
    font-weight: 600;
    line-height: 0.85;
    letter-spacing: -0.05em;
  }

  .facts {
    align-content: stretch;
    gap: 0;
    padding-block: 0.375rem;
  }

  .facts > div {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0 0.5rem;
    font-size: 0.9375rem;
  }

  .facts > div + div {
    border-top: 1px solid var(--ink);
  }

  .facts dd {
    font-size: 1.0625rem;
    font-weight: 700;
  }

  .faces {
    display: flex;
  }

  .faces i {
    display: grid;
    place-items: center;
    width: 2.25rem;
    height: 2.25rem;
    border: 2px solid var(--surface);
    border-radius: 50%;
    background: var(--soft);
    color: var(--on-soft);
    font-size: 0.875rem;
    font-style: normal;
    font-weight: 700;
  }

  .faces i + i {
    margin-left: -0.5rem;
  }

  .notes {
    display: grid;
    gap: 0.75rem;
  }

  @media (min-width: 768px) {
    .best {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 1.5rem;
    }

    .cover {
      --cover-ratio: 1;
      margin: 0;
    }

    .text {
      align-content: end;
    }

    .tiles {
      grid-column: 1 / -1;
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }

    .notes {
      grid-column: 1 / -1;
    }
  }

  @media (min-width: 768px) and (max-width: 1439px) {
    .tiles {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
</style>
