<script lang="ts">
  import {
    createScoreSheet,
    rankScores,
    removeScoreRound,
    SCORE_TEMPLATES,
    type ScoreSheet,
    type ScoreTemplateId,
  } from '@gamebox/core/table/score';
  import Chip from '../../lib/components/Chip.svelte';
  import Modal from '../../lib/components/Modal.svelte';
  import NameList from '../../lib/components/NameList.svelte';
  import Switch from '../../lib/components/Switch.svelte';
  import { effects } from '../../lib/effects.svelte.ts';
  import { readNames, saveNames } from '../../lib/names.ts';
  import { WHEEL_COLORS } from '../../lib/tiebreak.ts';
  import type { Board } from '../../lib/board.svelte.ts';
  import { openPlayForm } from '../../lib/play-draft.ts';
  import { session } from '../../lib/session.svelte.ts';
  import { share } from '../../lib/share.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import { SCORE } from './score.ts';
  import ToolShell from './ToolShell.svelte';
  import { formatNumber } from '../../lib/formats.ts';

  const TEMPLATES = Object.entries(SCORE_TEMPLATES) as [ScoreTemplateId, (typeof SCORE_TEMPLATES)[ScoreTemplateId]][];
  const QUICK = [-10, -5, -1, 1, 5, 10];

  const { roomId }: { roomId: string | null } = $props();

  let picked = $state<{ row: number; player: number } | null>(null);
  let draft = $state.raw<{ template: ScoreTemplateId; names: string[]; goal: string; lowestWins: boolean } | null>(null);
  let known = $state.raw<string[]>([]);
  const ready = readNames().then((names) => (known = names));

  type ScoreBoard = Board<ScoreSheet, Parameters<typeof SCORE.play>[1]>;
  const UNDO_MAX = 50;
  /** Points changed on this phone, with what each cell said before. */
  let done = $state.raw<readonly { row: number; player: number; value: number }[]>([]);

  function change(board: ScoreBoard, type: 'add' | 'set', value: number) {
    if (!picked) return;
    const before = board.state.cells[picked.row]?.[picked.player] ?? 0;
    board.play({ type, ...picked, value });
    if ((board.state.cells[picked.row]?.[picked.player] ?? 0) !== before) done = [...done, { ...picked, value: before }].slice(-UNDO_MAX);
    effects.play('tap');
  }
  function undo(board: ScoreBoard) {
    const last = done.at(-1);
    if (!last) return;
    done = done.slice(0, -1);
    board.play({ type: 'set', ...last });
  }
  function clear(board: ScoreBoard) {
    const sheet = board.state;
    board.play({ type: 'clear' });
    [done, picked] = [[], null];
    toasts.show('Marcador a cero.', { label: 'Deshacer', run: () => board.play({ type: 'start', sheet }) });
  }

  function removeRound(board: ScoreBoard) {
    const before = board.state;
    const sheet = removeScoreRound(before);
    if (sheet === before) return;
    board.play({ type: 'start', sheet });
    done = done.filter(({ row }) => row < sheet.rows.length);
    if (picked && picked.row >= sheet.rows.length) picked = null;
    toasts.show(`${before.rows.at(-1)} quitada.`, { label: 'Deshacer', run: () => board.play({ type: 'start', sheet: before }) });
  }
  /** The next person in the same row, and after the last one the row below. */
  function goOn({ players, rows }: ScoreSheet) {
    if (!picked) return;
    const player = (picked.player + 1) % players.length;
    const row = picked.row + (player === 0 ? 1 : 0);
    picked = row < rows.length ? { row, player } : null;
  }

  const shareScore = (sheet: ScoreSheet) =>
    void share({
      title: 'Marcador',
      text: rankScores(sheet).map(({ player, total, place }) => `${place}.º ${player.name}: ${formatNumber(total)}`).join('\n'),
    });
  /** The rest of the table goes in as guests: here they are only names. */
  const writeMatch = (sheet: ScoreSheet) =>
    void openPlayForm({
      players: rankScores(sheet).map(({ player: { id, name }, total, place }) => {
        const isMe = session.myId !== null && name.trim().toLowerCase() === session.myName?.trim().toLowerCase();
        return { id: isMe && session.myId ? session.myId : id, name, isGuest: !isMe, result: { rank: place, score: total } };
      }),
    });

  const edit = (sheet: ScoreSheet, names: readonly string[] | null) =>
    (draft = {
      template: sheet.template,
      names: [...(names ?? sheet.players.map(({ name }) => name))],
      goal: sheet.goal === null ? '' : String(sheet.goal),
      lowestWins: sheet.lowestWins,
    });

  function build(): ScoreSheet | null {
    if (!draft) return null;
    const goal = Math.trunc(Number(draft.goal));
    const sheet = createScoreSheet(draft.template, draft.names);
    void saveNames(sheet.players.map(({ name }) => name));
    return { ...sheet, lowestWins: draft.lowestWins, goal: goal > 0 && goal <= 99_999 ? goal : null };
  }
</script>

{#await ready then}
  <ToolShell title="Marcador" tool="marcador" game="score" {roomId} logic={SCORE} seed={() => createScoreSheet('free', known)}>
    {#snippet children(board, { names })}
      {@render sheetView(board.state, {
        change: (type, value) => change(board, type, value),
        undo: () => undo(board),
        addRound: () => {
          board.play({ type: 'round' });
          picked = { row: board.state.rows.length - 1, player: 0 };
        },
        removeRound: () => removeRound(board),
        clear: () => clear(board),
        setup: () => edit(board.state, names),
      })}
      {#if draft}
        <Modal title="Nueva puntuación" onclose={() => (draft = null)}>
          <form
            class="grid gap-5"
            onsubmit={(event) => {
              event.preventDefault();
              const sheet = build();
              if (sheet) board.play({ type: 'start', sheet });
              [draft, picked, done] = [null, null, []];
            }}
          >
            <div class="flex flex-wrap gap-2" role="group" aria-label="Plantilla">
              {#each TEMPLATES as [id, { label, goal }] (id)}
                <Chip pressed={draft.template === id} onclick={() => draft && (draft = { ...draft, template: id, goal: goal === null ? '' : String(goal) })}>{label}</Chip>
              {/each}
            </div>
            <NameList names={draft.names} onchange={(next) => draft && (draft = { ...draft, names: next })} />
            <label class="field">
              Puntos para ganar (opcional)
              <input class="input" type="number" inputmode="numeric" min="1" max="99999" value={draft.goal} oninput={(event) => draft && (draft = { ...draft, goal: event.currentTarget.value })} />
            </label>
            <Switch label="Gana quien tenga menos" checked={draft.lowestWins} onchange={(lowestWins) => draft && (draft = { ...draft, lowestWins })} />
            <button class="btn justify-self-start">Empezar de cero</button>
          </form>
        </Modal>
      {/if}
    {/snippet}
  </ToolShell>
{/await}

{#snippet sheetView(
  sheet: ScoreSheet,
  on: { change: (type: 'add' | 'set', value: number) => void; undo: () => void; addRound: () => void; removeRound: () => void; clear: () => void; setup: () => void },
)}
  {const standings = $derived(rankScores(sheet))}
  <ol class="podium" aria-label="Clasificación">
    {#each standings as { player, index, total, place, hasReachedGoal, behind } (player.id)}
      {const color = $derived(WHEEL_COLORS[index % WHEEL_COLORS.length] ?? WHEEL_COLORS[0])}
      <li class="peg" style:background={color.face} style:color={color.ink}>
        <span class="text-sm font-semibold">{place}.º</span>
        <span class="min-w-0 flex-1 truncate text-lg font-semibold">{player.name}</span>
        {#if behind > 0}<span class="text-sm">a {formatNumber(behind)}</span>{/if}
        {#if hasReachedGoal}<span class="text-sm font-semibold">¡Meta!</span>{/if}
        <strong class="text-3xl leading-none tabular-nums">{total}</strong>
      </li>
    {/each}
  </ol>

  <div class="scroller panel mt-4 p-0">
    <table>
      <thead>
        <tr>
          <th scope="col"><span class="sr-only">Concepto</span></th>
          {#each sheet.players as { id, name } (id)}<th scope="col">{name}</th>{/each}
        </tr>
      </thead>
      <tbody>
        {#each sheet.rows as label, row (row)}
          <tr>
            <th scope="row">{label}</th>
            {#each sheet.players as { id, name }, player (id)}
              <td>
                <button
                  type="button"
                  class={['cell', { 'is-picked': picked?.row === row && picked.player === player }]}
                  aria-label="{label} de {name}: {sheet.cells[row]?.[player] ?? 0}"
                  onclick={() => (picked = { row, player })}
                >
                  {sheet.cells[row]?.[player] ?? 0}
                </button>
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>

  <div class="mt-4 flex flex-wrap gap-3">
    {#if SCORE_TEMPLATES[sheet.template].hasRounds}
      <button type="button" class="btn" onclick={on.addRound}>Otra ronda</button>
      {#if sheet.rows.length > 1}<button type="button" class="btn btn-quiet" onclick={on.removeRound}>Quitar la última</button>{/if}
    {/if}
    <button type="button" class="btn btn-quiet" disabled={done.length === 0} onclick={on.undo}>Deshacer</button>
    <button type="button" class="btn btn-quiet" onclick={() => shareScore(sheet)}>Compartir</button>
    {#if session.myId}<button type="button" class="btn btn-quiet" onclick={() => writeMatch(sheet)}>Apuntar partida</button>{/if}
    <button type="button" class="btn btn-quiet" onclick={on.setup}>Jugadores y plantilla</button>
    <button type="button" class="btn btn-quiet" onclick={on.clear}>Poner a cero</button>
  </div>

  {#if picked && sheet.players[picked.player] && sheet.rows[picked.row]}
    <div class="pad panel" role="group" aria-label="Cambiar puntos">
      <div class="flex items-center justify-between gap-3">
        <p class="min-w-0 truncate"><strong>{sheet.players[picked.player]?.name}</strong>, {sheet.rows[picked.row]}</p>
        <div class="flex flex-none gap-2">
          <button type="button" class="btn btn-quiet px-3" onclick={() => goOn(sheet)}>Siguiente</button>
          <button type="button" class="btn btn-quiet px-3" onclick={() => (picked = null)}>Listo</button>
        </div>
      </div>
      <div class="grid grid-cols-7 gap-1.5">
        {#each QUICK as points (points)}
          {#if points === 1}
            <input
              class="input px-0 text-center text-lg font-semibold"
              inputmode="numeric"
              maxlength="6"
              aria-label="Puntos exactos"
              value={sheet.cells[picked.row]?.[picked.player] ?? 0}
              onfocus={(event) => event.currentTarget.select()}
              onchange={(event) => on.change('set', Math.trunc(Number(event.currentTarget.value)) || 0)}
            />
          {/if}
          <button type="button" class="btn px-0" onclick={() => on.change('add', points)}>{points > 0 ? `+${points}` : `−${-points}`}</button>
        {/each}
      </div>
    </div>
  {/if}
{/snippet}

<style>
  .podium {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
    gap: 0.5rem;
  }

  .peg {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    min-width: 0;
    padding: 0.625rem 0.875rem;
    border-radius: var(--radius);
  }

  .scroller {
    overflow-x: auto;
  }

  table {
    width: 100%;
    border-collapse: collapse;
  }

  th {
    max-width: 8rem;
    padding: 0.5rem 0.75rem;
    overflow: hidden;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* The names of the rows stay while the players scroll by. */
  tbody th,
  thead th:first-child {
    position: sticky;
    left: 0;
    background: var(--surface);
    text-align: left;
  }

  tbody tr {
    border-top: 1px solid var(--line);
  }

  td {
    padding: 0.25rem;
  }

  .cell {
    width: 100%;
    min-width: 3.5rem;
    min-height: var(--control);
    border-radius: var(--radius);
    font-size: 1.25rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
  }

  .cell.is-picked {
    background: var(--accent);
    color: var(--on-accent);
  }

  .pad {
    position: sticky;
    bottom: calc(6rem + var(--dock, 0px) + env(safe-area-inset-bottom));
    z-index: 5;
    display: grid;
    gap: 0.625rem;
    max-width: 34rem;
    margin: 1rem auto 0;
    border-color: var(--ink);
  }

  @media (min-width: 768px) {
    .pad {
      bottom: 1rem;
    }
  }
</style>
