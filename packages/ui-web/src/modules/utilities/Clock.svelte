<script lang="ts">
  import { createClock, formatClock, hasTimedOut, pauseClock, remainingAt, type ClockState } from '@gamebox/core/table/clock';
  import type { Board } from '../../lib/board.svelte.ts';
  import Chip from '../../lib/components/Chip.svelte';
  import Modal from '../../lib/components/Modal.svelte';
  import NameList from '../../lib/components/NameList.svelte';
  import { effects } from '../../lib/effects.svelte.ts';
  import { readNames, saveNames } from '../../lib/names.ts';
  import { WHEEL_COLORS } from '../../lib/tiebreak.ts';
  import { follow, untilNextStep } from '../../lib/ticker.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import { CLOCK } from './clock.ts';
  import Stepper from '../../lib/components/Stepper.svelte';
  import ToolShell from './ToolShell.svelte';

  const PRESETS = [
    [3, 2, 'Relámpago'],
    [5, 0, 'Rápida'],
    [10, 5, 'Tranquila'],
    [25, 10, 'Larga'],
  ] as const;
  const LOW_MS = 10_000;

  const { roomId }: { roomId: string | null } = $props();

  let now = $state(Date.now());
  let warned = $state('');
  let hurried = $state('');
  let draft = $state.raw<{ names: string[]; minutes: number; increment: number } | null>(null);
  let known = $state.raw<string[]>([]);
  const ready = readNames().then((names) => (known = names.slice(0, 2)));

  /** Only while it runs, and only when a figure changes: tenths in the last seconds. */
  const run = (clock: ClockState) =>
    follow(() => {
      now = Date.now();
      const left = remainingAt(clock, clock.active, now);
      if (clock.runningSince === null || left === 0) return null;
      const next = left > LOW_MS ? Math.min(untilNextStep(left, 1000), left - LOW_MS) : untilNextStep(left, 100);
      return { next, end: left > LOW_MS ? left - LOW_MS + 1 : left };
    });

  function reset(board: Board<ClockState, Parameters<typeof CLOCK.play>[1]>) {
    // Paused, so that the turn that was running keeps what it had already spent.
    const clock = pauseClock(board.state, now);
    board.play({ type: 'reset' });
    toasts.show('Reloj a cero.', { label: 'Deshacer', run: () => board.play({ type: 'start', clock }) });
  }

  function warn(clock: ClockState) {
    const key = `${clock.turns}:${clock.runningSince}`;
    const left = remainingAt(clock, clock.active, now);
    // Whoever thinks looks at the table, not at the phone.
    if (clock.runningSince !== null && left > 0 && left < LOW_MS && hurried !== key) {
      hurried = key;
      effects.play('handoff');
    }
    if (clock.runningSince === null || !hasTimedOut(clock, now) || warned === key) return;
    warned = key;
    effects.play('alarm');
  }

  const edit = (clock: ClockState, names: readonly string[] | null) =>
    (draft = {
      names: [...(names ?? clock.players.map(({ name }) => name))],
      minutes: clock.startMs / 60_000,
      increment: clock.incrementMs / 1000,
    });

  function tap(board: Board<ClockState, Parameters<typeof CLOCK.play>[1]>) {
    board.play(board.state.runningSince === null ? { type: 'go' } : { type: 'pass', turn: board.state.turns });
    now = Date.now();
    effects.play('tap');
  }
</script>

{#await ready then}
  <ToolShell title="Reloj" tool="reloj" game="clock" {roomId} logic={CLOCK} seed={() => createClock(known, 5, 0)}>
    {#snippet children(board, { names })}
      <div class={['faces', { 'is-duel': board.state.players.length === 2 }]} {@attach () => run(board.state)} {@attach () => warn(board.state)}>
        {#each board.state.players as player, index (player.id)}
          {const color = $derived(WHEEL_COLORS[index % WHEEL_COLORS.length] ?? WHEEL_COLORS[0])}
          {const left = $derived(remainingAt(board.state, index, now))}
          {const isActive = $derived(index === board.state.active)}
          <button
            type="button"
            class={['face', { 'is-active': isActive, 'is-out': left === 0 }]}
            style:--color={color.face}
            style:--on={color.ink}
            aria-label="{player.name}, {formatClock(left)}{isActive ? board.state.runningSince === null ? ', empezar' : ', terminar turno' : ''}"
            disabled={!isActive || (left === 0 && board.state.players.length === 1)}
            onclick={() => tap(board)}
          >
            <span class="max-w-full truncate text-xl font-semibold">{player.name}</span>
            <span class={['time', { 'is-low': left > 0 && left < LOW_MS }]}>{formatClock(left)}</span>
            <span class="text-sm font-semibold">
              {left === 0 ? 'Sin tiempo' : isActive ? (board.state.runningSince === null ? 'Toca para empezar' : 'Toca al terminar') : ''}
            </span>
          </button>
        {/each}
      </div>
      {#if board.state.turns > 0}<p class="hint mt-3" role="status">Turno {board.state.turns + 1}</p>{/if}
      <div class="mt-4 flex flex-wrap gap-3">
        {#if board.state.runningSince !== null}
          <button type="button" class="btn" onclick={() => board.play({ type: 'pause' })}>Pausa</button>
        {:else}
          <button type="button" class="btn" disabled={hasTimedOut(board.state, now)} onclick={() => board.play({ type: 'go' })}>
            {board.state.turns === 0 ? 'Empezar' : 'Seguir'}
          </button>
        {/if}
        <button type="button" class="btn btn-quiet" onclick={() => reset(board)}>Reiniciar</button>
        <button type="button" class="btn btn-quiet" onclick={() => edit(board.state, names)}>Tiempo y jugadores</button>
      </div>

      {#if draft}
        <Modal title="Preparar el reloj" onclose={() => (draft = null)}>
          <form
            class="grid gap-5"
            onsubmit={(event) => {
              event.preventDefault();
              if (!draft) return;
              const clock = createClock(draft.names, draft.minutes, draft.increment);
              void saveNames(clock.players.map(({ name }) => name));
              board.play({ type: 'start', clock });
              draft = null;
            }}
          >
            <div class="flex flex-wrap gap-2" role="group" aria-label="Tiempos habituales">
              {#each PRESETS as [minutes, increment, label] (label)}
                <Chip pressed={draft.minutes === minutes && draft.increment === increment} onclick={() => draft && (draft = { ...draft, minutes, increment })}>
                  {label}, {minutes}{increment > 0 ? ` + ${increment}` : ''}
                </Chip>
              {/each}
            </div>
            <div class="flex flex-wrap gap-x-8 gap-y-4">
              <Stepper label="Minutos por persona" value={draft.minutes} min={1} max={180} onchange={(minutes) => draft && (draft = { ...draft, minutes })} />
              <Stepper label="Segundos extra por turno" value={draft.increment} min={0} max={120} step={5} onchange={(increment) => draft && (draft = { ...draft, increment })} />
            </div>
            <NameList names={draft.names} onchange={(next) => draft && (draft = { ...draft, names: next })} />
            <button class="btn justify-self-start">Empezar de cero</button>
          </form>
        </Modal>
      {/if}
    {/snippet}
  </ToolShell>
{/await}

<style>
  .faces {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
    gap: 0.75rem;
  }

  .is-duel .face {
    min-height: clamp(10rem, 30dvh, 18rem);
  }

  .face {
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 0.25rem;
    min-width: 0;
    min-height: 8rem;
    padding: 1rem;
    border: 4px solid var(--color);
    border-radius: var(--radius);
    background: var(--surface);
    touch-action: manipulation;
  }

  .face.is-active {
    background: var(--color);
    color: var(--on);
    cursor: pointer;
  }

  .face.is-out {
    opacity: 0.55;
  }

  .time {
    font-size: clamp(3rem, 16vw, 5.5rem);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .is-duel .time {
    font-size: clamp(4rem, 20vw, 7rem);
  }

  .time.is-low {
    animation: beat 500ms ease-in-out infinite alternate;
  }

  @keyframes beat {
    to {
      transform: scale(1.06);
    }
  }

  /* Face to face, with the phone between both, each one reads their own side. */
  @media (max-width: 640px) {
    .is-duel .face:first-child {
      rotate: 180deg;
    }
  }
</style>
