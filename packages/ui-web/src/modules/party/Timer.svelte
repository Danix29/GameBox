<script lang="ts">
  import { timeLeft, type Countdown } from '@gamebox/core/party/countdown';
  import { effects } from '../../lib/effects.svelte.ts';
  import { follow, untilNextStep } from '../../lib/ticker.ts';

  const { timer, onover }: { timer: Countdown; onover?: () => void } = $props();

  let now = $state(Date.now());
  const left = $derived(timeLeft(timer, now));
  const seconds = $derived(Math.ceil(left / 1000));

  $effect(() => {
    if (timer.runningSince === null) return;
    // Opened when the time was already over: nobody needs the alarm.
    let isLate = true;
    return follow(() => {
      now = Date.now();
      const rest = timeLeft(timer, now);
      if (rest > 0) {
        isLate = false;
        return { next: untilNextStep(rest, 1000), end: rest };
      }
      if (!isLate) effects.play('alarm');
      onover?.();
      return null;
    });
  });
</script>

<div class="timer" role="timer" aria-label="Tiempo que queda">
  <strong class="text-3xl leading-none tabular-nums">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</strong>
  <span class="track" aria-hidden="true">
    <span class={['bar', { 'is-low': seconds <= 10 }]} style:transform="scaleX({Math.min(1, (seconds * 1000) / timer.totalMs)})"></span>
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
    transition: transform 240ms var(--ease-out);
  }

  .bar.is-low {
    background: var(--danger);
  }
</style>
