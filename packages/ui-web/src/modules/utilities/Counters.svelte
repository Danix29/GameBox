<script lang="ts">
  import { createCounterBoard, type CounterBoard } from '@gamebox/core/table/score';
  import Chip from '../../lib/components/Chip.svelte';
  import Modal from '../../lib/components/Modal.svelte';
  import NameList from '../../lib/components/NameList.svelte';
  import { effects } from '../../lib/effects.svelte.ts';
  import { readNames, saveNames } from '../../lib/names.ts';
  import { WHEEL_COLORS } from '../../lib/tiebreak.ts';
  import type { Board } from '../../lib/board.svelte.ts';
  import { COUNTERS } from './counters.ts';
  import Stepper from '../../lib/components/Stepper.svelte';
  import ToolShell from './ToolShell.svelte';

  const STARTS = [3, 10, 20, 40, 100];
  const EXTRAS = ['Madera', 'Oro', 'Comida', 'Maná', 'Escudo'];

  const { roomId }: { roomId: string | null } = $props();

  let shown = $state(0);
  let draft = $state.raw<{ names: string[]; start: number; extras: string[] } | null>(null);
  let known = $state.raw<string[]>([]);
  const ready = readNames().then((names) => (known = names));

  type Change = { playerId: string; counter: number; delta: number };
  const UNDO_MAX = 50;
  /** What was done on this phone. Undoing does the opposite, so it never erases what others did. */
  let done = $state.raw<readonly Change[]>([]);

  function count(board: Board<CounterBoard, Parameters<typeof COUNTERS.play>[1]>, change: Change) {
    const valueOf = ({ players }: CounterBoard) => players.find(({ id }) => id === change.playerId)?.values[change.counter] ?? 0;
    const before = valueOf(board.state);
    board.play({ type: 'change', ...change });
    // The limits may have cut the change short.
    const delta = valueOf(board.state) - before;
    if (delta !== 0) done = [...done, { ...change, delta }].slice(-UNDO_MAX);
    effects.play('tap');
  }
  function undo(board: Board<CounterBoard, Parameters<typeof COUNTERS.play>[1]>) {
    const last = done.at(-1);
    if (!last) return;
    done = done.slice(0, -1);
    board.play({ type: 'change', ...last, delta: -last.delta });
  }

  const edit = (board: CounterBoard, names: readonly string[] | null) =>
    (draft = {
      names: [...(names ?? board.players.map(({ name }) => name))],
      start: board.start,
      extras: board.labels.slice(1),
    });
</script>

{#await ready then}
  <ToolShell title="Vidas y recursos" tool="contadores" game="counters" {roomId} logic={COUNTERS} seed={() => createCounterBoard(known, ['Vidas'], 20)}>
    {#snippet children(board, { names })}
      {#if board.state.labels.length > 1}
        <div class="mb-4 flex flex-wrap gap-2" role="group" aria-label="Qué se cuenta">
          {#each board.state.labels as label, index (index)}
            <Chip pressed={shown === index} onclick={() => (shown = index)}>{label}</Chip>
          {/each}
        </div>
      {/if}
      <div class="mats">
        {#each board.state.players as player, index (player.id)}
          {@render mat(board.state, player, index, (delta) =>
            count(board, { playerId: player.id, counter: Math.min(shown, board.state.labels.length - 1), delta }))}
        {/each}
      </div>
      <div class="mt-4 flex flex-wrap gap-3">
        <button type="button" class="btn btn-quiet" disabled={done.length === 0} onclick={() => undo(board)}>Deshacer</button>
        <button type="button" class="btn btn-quiet" onclick={() => edit(board.state, names)}>Jugadores y contadores</button>
      </div>

      {#if draft}
        <Modal title="Nuevos contadores" onclose={() => (draft = null)}>
          <form
            class="grid gap-5"
            onsubmit={(event) => {
              event.preventDefault();
              if (!draft) return;
              const next = createCounterBoard(draft.names, ['Vidas', ...draft.extras], draft.start);
              void saveNames(next.players.map(({ name }) => name));
              board.play({ type: 'start', board: next });
              [draft, shown, done] = [null, 0, []];
            }}
          >
            <Stepper label="Vidas al empezar" value={draft.start} min={0} max={9999} onchange={(start) => draft && (draft = { ...draft, start })} />
            <div class="flex flex-wrap gap-2" role="group" aria-label="Vidas habituales">
              {#each STARTS as start (start)}
                <Chip pressed={draft.start === start} onclick={() => draft && (draft = { ...draft, start })}>{start}</Chip>
              {/each}
            </div>
            <div>
              <p class="mb-2 font-semibold">Contar también</p>
              <div class="flex flex-wrap gap-2">
                {#each EXTRAS as extra (extra)}
                  <Chip
                    pressed={draft.extras.includes(extra)}
                    onclick={() => draft && (draft = { ...draft, extras: draft.extras.includes(extra) ? draft.extras.filter((other) => other !== extra) : [...draft.extras, extra] })}
                  >
                    {extra}
                  </Chip>
                {/each}
              </div>
            </div>
            <NameList names={draft.names} onchange={(next) => draft && (draft = { ...draft, names: next })} />
            <button class="btn justify-self-start">Empezar de cero</button>
          </form>
        </Modal>
      {/if}
    {/snippet}
  </ToolShell>
{/await}

{#snippet mat(state: CounterBoard, player: CounterBoard['players'][number], index: number, change: (delta: number) => void)}
  {const color = $derived(WHEEL_COLORS[index % WHEEL_COLORS.length] ?? WHEEL_COLORS[0])}
  {const counter = $derived(Math.min(shown, state.labels.length - 1))}
  {const value = $derived(player.values[counter] ?? 0)}
  <section class="mat" style:background={color.face} style:color={color.ink} aria-label={player.name}>
    <h2 class="truncate text-lg">{player.name}</h2>
    <div class="row">
      <button type="button" class="big" aria-label="Quitar 1 a {player.name}" onclick={() => change(-1)}>−</button>
      <output class={['value', { 'is-out': counter === 0 && value <= 0 }]}>{value}</output>
      <button type="button" class="big" aria-label="Sumar 1 a {player.name}" onclick={() => change(1)}>+</button>
    </div>
    <div class="flex justify-between gap-2">
      <button type="button" class="small" onclick={() => change(-5)}>−5</button>
      {#if state.labels.length > 1}
        <p class="min-w-0 flex-1 text-center text-sm">
          {state.labels.flatMap((label, position) => (position === counter ? [] : [`${label} ${player.values[position] ?? 0}`])).join(', ')}
        </p>
      {/if}
      <button type="button" class="small" onclick={() => change(5)}>+5</button>
    </div>
  </section>
{/snippet}

<style>
  .mats {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr));
    gap: 0.75rem;
  }

  .mat {
    display: grid;
    gap: 0.25rem;
    padding: 0.875rem 1rem;
    border-radius: var(--radius);
  }

  .row {
    display: grid;
    grid-template-columns: 4rem minmax(0, 1fr) 4rem;
    align-items: center;
  }

  .value {
    font-size: 4rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    line-height: 1.1;
    text-align: center;
  }

  .value.is-out {
    opacity: 0.45;
  }

  .big,
  .small {
    border-radius: var(--radius);
    background: rgb(0 0 0 / 0.2);
    font-weight: 700;
    cursor: pointer;
    touch-action: manipulation;
    transition: transform 100ms ease-out;
  }

  .big {
    min-height: 4rem;
    font-size: 2rem;
  }

  .small {
    min-width: 3rem;
    min-height: 2.5rem;
  }

  .big:active,
  .small:active {
    transform: scale(0.94);
  }

  .big:focus-visible,
  .small:focus-visible {
    outline-color: currentcolor;
  }
</style>
