<script lang="ts">
  import { formatDate } from '../../lib/formats.ts';
  import Fold from '../../lib/components/Fold.svelte';
  import { buildTrend, nearestIndex } from './trend.ts';

  const HEIGHT = 120;
  /** Room for the labels of the axis and for half a marker. */
  const LEFT = 44;
  const EDGE = 8;

  const {
    title,
    trend,
  }: { title: string; trend: readonly { playedAt: string; elo: number }[] } = $props();

  let width = $state(320);
  let active = $state<number | null>(null);
  const plotWidth = $derived(Math.max(40, width - LEFT - EDGE));
  const line = $derived(buildTrend(trend, plotWidth, HEIGHT));
  const last = $derived(line.points.at(-1));
  const shown = $derived(line.points[active ?? line.points.length - 1]);

  /** Measured when the pointer enters, not on every move. */
  let left = 0;
  const measure = (event: PointerEvent & { currentTarget: SVGSVGElement }) => (left = event.currentTarget.getBoundingClientRect().left);

  function follow(event: PointerEvent) {
    active = nearestIndex(line.points, event.clientX - left - LEFT);
  }

  function onkeydown(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const from = active ?? line.points.length - 1;
    active = Math.max(0, Math.min(line.points.length - 1, from + step));
  }
</script>

<figure class="grid gap-1.5" bind:clientWidth={width}>
  <figcaption class="flex flex-wrap items-baseline justify-between gap-x-3">
    <span class="font-semibold">Elo en {title}</span>
    {#if shown}
      <span class="hint" role="status">
        <strong class="text-ink tabular-nums">{shown.elo}</strong> el {formatDate(shown.playedAt, 'full')}
      </span>
    {/if}
  </figcaption>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <svg
    {width}
    height={HEIGHT + 2 * EDGE}
    role="img"
    aria-label="Evolución del Elo en {title}. Usa las flechas para recorrer las partidas."
    tabindex="0"
    onpointerenter={measure}
    onpointermove={follow}
    onpointerleave={() => (active = null)}
    {onkeydown}
    onblur={() => (active = null)}
  >
    <g transform="translate({LEFT} {EDGE})">
      {#each line.ticks as { elo, y } (elo)}
        <line x1="0" x2={plotWidth} y1={y} y2={y} class="grid-line" />
        <text x="-8" {y} dy="0.32em" text-anchor="end">{elo}</text>
      {/each}
      {#if active !== null && shown}
        <line x1={shown.x} x2={shown.x} y1="0" y2={HEIGHT} class="crosshair" />
      {/if}
      <path d={line.path} class="line" />
      {#if last && shown}
        <circle cx={shown.x} cy={shown.y} r="5" class="dot" />
      {/if}
    </g>
  </svg>
  <Fold label="Ver en una tabla" class="text-sm">
    <table class="mt-1 tabular-nums">
      <thead><tr><th scope="col">Fecha</th><th scope="col">Elo</th></tr></thead>
      <tbody>
        {#each line.points.toReversed() as { playedAt, elo }, index (index)}
          <tr><td>{formatDate(playedAt, 'full')}</td><td>{elo}</td></tr>
        {/each}
      </tbody>
    </table>
  </Fold>
</figure>

<style>
  svg {
    display: block;
    border-radius: var(--radius);
    touch-action: pan-y;
  }

  .grid-line {
    stroke: var(--line);
    stroke-width: 1;
  }

  .crosshair {
    stroke: var(--muted);
    stroke-width: 1;
  }

  .line {
    fill: none;
    stroke: var(--data);
    stroke-linecap: round;
    stroke-linejoin: round;
    stroke-width: 2;
  }

  .dot {
    fill: var(--data);
    stroke: var(--surface);
    stroke-width: 2;
  }

  text {
    fill: var(--muted);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }

  th,
  td {
    padding: 0.125rem 1.25rem 0.125rem 0;
    text-align: left;
  }
</style>
