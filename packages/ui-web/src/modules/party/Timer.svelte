<script lang="ts">
  import { timeLeft, type Countdown } from '@gamebox/core/party/countdown';
  import { effects } from '../../lib/effects.svelte.ts';

  const { timer, onover }: { timer: Countdown; onover?: () => void } = $props();

  let now = $state(Date.now());
  const left = $derived(timeLeft(timer, now));
  const seconds = $derived(Math.ceil(left / 1000));

  $effect(() => {
    if (timer.runningSince === null) return;
    now = Date.now();
    let hasRung = timeLeft(timer, now) === 0;
    if (hasRung) onover?.();
    const interval = setInterval(() => {
      now = Date.now();
      if (hasRung || timeLeft(timer, now) > 0) return;
      hasRung = true;
      effects.play('alarm');
      onover?.();
    }, 200);
    return () => clearInterval(interval);
  });
</script>

<div class="timer" role="timer" aria-label="Tiempo que queda">
  <strong class="text-3xl leading-none tabular-nums">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</strong>
  <span class="track" aria-hidden="true">
    <span class={['bar', { 'is-low': left < 10_000 }]} style:transform="scaleX({left / timer.totalMs})"></span>
  </span>
</div>

<style>
  .timer {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 0.75rem;
  }

  .track {
    height: 0.75rem;
    overflow: hidden;
    border-radius: var(--radius);
    background: var(--line);
  }

  .bar {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: inherit;
    background: var(--accent-text);
    transform-origin: left;
    transition: transform 200ms linear;
  }

  .bar.is-low {
    background: var(--danger);
  }
</style>
