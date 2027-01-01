<script lang="ts">
  import Icon from '../../../lib/components/Icon.svelte';
  import { countLabel, formatMinutes } from '../../../lib/labels.ts';
  import type { FeatureProps } from './features.ts';

  const { entries, filters, onfilter }: FeatureProps = $props();

  const SEATS = 6;
  const COLORS = ['--red', '--blue', '--orange', '--green', '--purple', '--yellow'] as const;
  /** The last one is no limit. */
  const TIMES = [15, 30, 45, 60, 90, 120, null] as const;

  const seated = $derived(filters.players ?? 0);
  const time = $derived(Math.max(0, TIMES.findIndex((minutes) => minutes === filters.maxDuration)));
  const timeLabel = $derived(filters.maxDuration === null ? 'Todo el rato' : formatMinutes(filters.maxDuration));
</script>

<section class="who" aria-labelledby="who-title">
  <h2 id="who-title">¿Cuántos jugáis?</h2>
  <div class="seats">
    {#each { length: SEATS }, index (index)}
      {const count = $derived(index + 1)}
      <button
        type="button"
        class={{ 'is-in': count <= seated }}
        style:--piece="var({COLORS[index]})"
        aria-pressed={count === seated}
        aria-label={countLabel(count, 'jugador', 'jugadores')}
        onclick={() => onfilter({ players: count === seated ? null : count })}
      >
        <Icon name="meeple" size={28} />
        <span>{count}</span>
      </button>
    {/each}
  </div>
  <label class="time">
    <span>Tenemos</span>
    <output class="font-semibold">{timeLabel}</output>
    <input
      type="range"
      min="0"
      max={TIMES.length - 1}
      value={time}
      aria-valuetext={timeLabel}
      oninput={({ currentTarget }) => onfilter({ maxDuration: TIMES[currentTarget.valueAsNumber] ?? null })}
    />
  </label>
  <p class="font-semibold" role="status">{countLabel(entries.length, 'juego encaja', 'juegos encajan')}</p>
</section>

<style>
  .who {
    display: grid;
    gap: 1rem;
    margin-bottom: 1.5rem;
  }

  .seats {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 0.5rem;
  }

  .seats button {
    display: grid;
    justify-items: center;
    gap: 0.125rem;
    min-height: 4.25rem;
    padding-block: 0.625rem 0.375rem;
    border-radius: 18px;
    background: var(--soft);
    box-shadow: 0 4px 0 var(--under);
    color: var(--on-soft);
    font-weight: 600;
    cursor: pointer;
    transition: transform 160ms var(--ease-out);
  }

  .seats button:active {
    transform: translateY(3px);
  }

  .seats .is-in {
    background: var(--surface);
    color: var(--ink);
  }

  .is-in > :global(svg) {
    color: var(--piece);
  }

  .time {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0.25rem 1rem;
  }

  .time input {
    grid-column: 1 / -1;
    width: 100%;
    min-height: 2.5rem;
  }
</style>
