<script lang="ts">
  import { addDeductionLine, cycleMark, deductionSheetSchema, markOf, type DeductionMark, type DeductionSheet } from '@gamebox/core/table/deduction';
  import ConfirmDialog from '../../lib/components/ConfirmDialog.svelte';
  import ToolHeader from '../../lib/components/ToolHeader.svelte';
  import { readNames } from '../../lib/names.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import { readTool, writeTool } from '../../lib/tool-store.ts';

  const KEY = 'notas';
  const SAVE_MS = 300;
  const MARKS: Readonly<Record<DeductionMark, { sign: string; label: string }>> = {
    '': { sign: '', label: 'sin marcar' },
    no: { sign: '✕', label: 'no' },
    yes: { sign: '✓', label: 'sí' },
    maybe: { sign: '?', label: 'quizá' },
  };
  const ROWS = ['Sospechoso 1', 'Sospechoso 2', 'Sospechoso 3', 'Lugar 1', 'Lugar 2', 'Objeto 1', 'Objeto 2'];

  let sheet = $state.raw<DeductionSheet>({ text: '', rows: [], columns: [], marks: {} });
  let isClearing = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const fresh = async (): Promise<DeductionSheet> => ({
    text: '',
    rows: ROWS,
    columns: (await readNames()).slice(0, 6),
    marks: {},
  });
  const ready = (async () => {
    sheet = (await readTool(KEY, deductionSheetSchema)) ?? (await fresh());
  })();

  const save = () => {
    clearTimeout(timer);
    timer = undefined;
    void writeTool(KEY, sheet);
  };
  function change(next: DeductionSheet) {
    sheet = next;
    clearTimeout(timer);
    timer = setTimeout(save, SAVE_MS);
  }
  // Leaving the page must not lose the last letters.
  $effect(() => () => {
    if (timer !== undefined) save();
  });

  /** The marks stay in the sheet, so putting the line back brings them too. */
  function dropLast(side: 'rows' | 'columns') {
    const label = sheet[side].at(-1);
    if (label === undefined) return;
    change({ ...sheet, [side]: sheet[side].slice(0, -1) });
    toasts.show(`Has quitado «${label}».`, {
      label: 'Deshacer',
      run: () => change({ ...sheet, [side]: [...sheet[side], label] }),
    });
  }

  const replaceAt = (list: readonly string[], index: number, value: string) =>
    list.map((item, position) => (position === index ? value : item));
</script>

<ToolHeader title="Notas" area="mesa">
  <button type="button" class="btn btn-quiet" onclick={() => (isClearing = true)}>Hoja nueva</button>
</ToolHeader>

{#await ready then}
  <div class="grid gap-4">
    <section class="panel overflow-hidden p-0" aria-label="Cuadrícula de pistas">
      <div class="overflow-x-auto">
        <table>
          <thead>
            <tr>
              <th scope="col"><span class="sr-only">Pista</span></th>
              {#each sheet.columns as column, index (index)}
                <th scope="col">
                  <input
                    class="label text-center"
                    value={column}
                    maxlength="40"
                    aria-label="Columna {index + 1}"
                    oninput={(event) => change({ ...sheet, columns: replaceAt(sheet.columns, index, event.currentTarget.value) })}
                  />
                </th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each sheet.rows as row, y (y)}
              <tr>
                <th scope="row">
                  <input
                    class="label"
                    value={row}
                    maxlength="40"
                    aria-label="Fila {y + 1}"
                    oninput={(event) => change({ ...sheet, rows: replaceAt(sheet.rows, y, event.currentTarget.value) })}
                  />
                </th>
                {#each sheet.columns as column, x (x)}
                  {const mark = $derived(markOf(sheet, y, x))}
                  <td>
                    <button type="button" class="cell" data-mark={mark} aria-label="{row}, {column}: {MARKS[mark].label}" onclick={() => change(cycleMark(sheet, y, x))}>
                      {MARKS[mark].sign}
                    </button>
                  </td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>
    <div class="flex flex-wrap gap-3">
      <button type="button" class="btn btn-quiet" disabled={sheet.rows.length >= 60} onclick={() => change(addDeductionLine(sheet, 'rows', `Pista ${sheet.rows.length + 1}`))}>Añadir fila</button>
      <button type="button" class="btn btn-quiet" disabled={sheet.rows.length === 0} onclick={() => dropLast('rows')}>Quitar fila</button>
      <button type="button" class="btn btn-quiet" disabled={sheet.columns.length >= 12} onclick={() => change(addDeductionLine(sheet, 'columns', `Jugador ${sheet.columns.length + 1}`))}>Añadir columna</button>
      <button type="button" class="btn btn-quiet" disabled={sheet.columns.length === 0} onclick={() => dropLast('columns')}>Quitar columna</button>
    </div>
    <label class="field">
      Apuntes
      <textarea
        class="input min-h-40 py-3"
        maxlength="5000"
        value={sheet.text}
        placeholder="Quién ha preguntado qué, y a quién"
        oninput={(event) => change({ ...sheet, text: event.currentTarget.value })}
      ></textarea>
    </label>
    <p class="hint">Se guarda en este dispositivo. Nadie más la ve.</p>
  </div>
{/await}

{#if isClearing}
  <ConfirmDialog
    title="¿Empezar una hoja nueva?"
    body="Se borran las marcas, los nombres y los apuntes de esta."
    confirmLabel="Borrar y empezar"
    onconfirm={async () => change(await fresh())}
    onclose={() => (isClearing = false)}
  />
{/if}

<style>
  table {
    width: 100%;
    border-collapse: collapse;
  }

  th[scope='row'],
  thead th:first-child {
    position: sticky;
    left: 0;
    z-index: 1;
    background: var(--surface);
  }

  thead th {
    min-width: 5rem;
  }

  th[scope='row'] {
    min-width: 9rem;
  }

  tbody tr {
    border-top: 1px solid var(--line);
  }

  .label {
    width: 100%;
    min-height: var(--control);
    padding-inline: 0.75rem;
    border-radius: var(--radius);
    background: none;
    font-weight: 600;
  }

  td {
    padding: 0.125rem;
    border-left: 1px solid var(--line);
  }

  .cell {
    display: block;
    width: 100%;
    min-height: var(--control);
    border-radius: var(--radius);
    font-size: 1.25rem;
    font-weight: 700;
    cursor: pointer;
  }

  .cell[data-mark='yes'] {
    background: var(--green);
    color: #ffffff;
  }

  .cell[data-mark='no'] {
    color: var(--danger);
  }

  .cell[data-mark='maybe'] {
    background: var(--accent);
    color: var(--on-accent);
  }
</style>
