<script lang="ts">
  import type { RecommendationResult, RecommendationWarning, ScoreBreakdown, WarningCode } from '@gamebox/core';
  import Cover from '../../lib/components/Cover.svelte';
  import { playersLabel } from '../../lib/labels.ts';
  import { library } from '../../lib/library.svelte.ts';
  import { playNowHash } from '../../lib/shelf.ts';

  const REASONS_MAX = 4;
  const PARTS: Record<keyof ScoreBreakdown, string> = {
    fit: 'Encaja con quienes jugáis',
    novelty: 'Partidas anteriores',
    motivations: 'Lo que os apetece',
    bestPlayers: 'Número ideal de jugadores',
    duration: 'Aprovecha el tiempo',
    setup: 'Se prepara rápido',
    knowsRules: 'Alguien sabe las reglas',
    cooldown: 'Jugado hace poco',
    age: 'Edad',
    complexity: 'Dificultad',
    copies: 'Copias que faltan',
  };
  const STRONG: ReadonlySet<WarningCode> = new Set(['out_of_range', 'flopped']);
  const either = new Intl.ListFormat('es', { type: 'disjunction' });

  const { result, isDetailed }: { result: RecommendationResult; isDetailed: boolean } = $props();
  const { game, specs } = $derived(result);
  const playNow = $derived(playNowHash(game));
  const facts = $derived(
    [
      playersLabel(specs.min_players, specs.max_players),
      specs.duration_min && `${specs.duration_min}\u00a0min`,
      isDetailed && specs.weight && `Dificultad ${specs.weight.toLocaleString('es')} de 5`,
    ].filter(Boolean),
  );
  const parts = $derived(
    (Object.keys(PARTS) as (keyof ScoreBreakdown)[]).filter((key) => result.breakdown[key] !== 0),
  );

  function explain({ message, platformIds }: RecommendationWarning): string {
    if (platformIds.length === 0) return message;
    return `${message} (${either.format(platformIds.map((id) => library.platformName(id)))})`;
  }
</script>

<article class="panel card">
  <div class="cover-box"><Cover {game} /></div>
  <div class="grid min-w-0 content-start gap-2.5">
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0">
        <h3 class="break-words">{game.title}</h3>
        <p class="hint">{facts.join(', ')}</p>
      </div>
      <p class={['score', { 'is-out': result.isOutOfRange }]}>
        <span class="block text-2xl leading-none font-bold">{result.score} %</span>
        <span class="block text-xs font-medium">afinidad</span>
      </p>
    </div>
    {#if result.reasons.length > 0}
      <ul class="flex flex-wrap gap-1.5" aria-label="Motivos">
        {#each isDetailed ? result.reasons : result.reasons.slice(0, REASONS_MAX) as reason (reason.code)}
          <li class="rounded-full border-2 border-line px-2.5 py-0.5 text-sm">{reason.message}</li>
        {/each}
      </ul>
    {/if}
    {#if result.warnings.length > 0}
      <ul class="grid gap-1.5" aria-label="Avisos">
        {#each result.warnings as warning, index (index)}
          <li class={['warning', { 'is-strong': STRONG.has(warning.code) }]}>
            {explain(warning)}
          </li>
        {/each}
      </ul>
    {/if}
    {#if playNow}<a class="btn justify-self-start" href={playNow} aria-label="Jugar ahora a {game.title}">Jugar ahora</a>{/if}
    {#if isDetailed}
      <details class="text-sm">
        <summary class="w-fit cursor-pointer py-1 font-semibold">Cómo sale esta nota</summary>
        <dl class="grid max-w-xs grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 pt-1">
          {#each parts as key (key)}
            <dt>{key === 'novelty' && result.playCount === 0 ? 'Sin partidas apuntadas' : PARTS[key]}</dt>
            <dd class="text-right tabular-nums">
              {result.breakdown[key].toLocaleString('es', { signDisplay: 'always' })}
            </dd>
          {/each}
        </dl>
      </details>
    {/if}
  </div>
</article>

<style>
  .card {
    display: grid;
    grid-template-columns: 4.75rem minmax(0, 1fr);
    gap: 1rem;
    /* Skips the work of cards that are off screen. */
    content-visibility: auto;
    contain-intrinsic-size: auto 12rem;
  }

  .cover-box {
    font-size: 0.6875rem;
  }

  .score {
    flex: none;
    padding: 0.5rem 0.625rem;
    border-radius: 0.875rem;
    background: var(--yellow);
    color: #1b1f4b;
    font-family: var(--font-display);
    text-align: center;
  }

  .score.is-out {
    background: none;
    color: var(--muted);
    box-shadow: inset 0 0 0 2px var(--line);
  }

  .warning {
    padding: 0.25rem 0.625rem;
    border-left: 4px solid var(--yellow);
    background: color-mix(in srgb, var(--yellow) 14%, var(--surface));
    font-size: 0.875rem;
  }

  .warning.is-strong {
    border-color: var(--red);
    background: color-mix(in srgb, var(--red) 14%, var(--surface));
  }

  @media (min-width: 640px) {
    .card {
      grid-template-columns: 6rem minmax(0, 1fr);
    }
  }
</style>
