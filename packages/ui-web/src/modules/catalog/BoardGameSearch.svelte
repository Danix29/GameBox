<script lang="ts">
  import BggCredit from '../../lib/components/BggCredit.svelte';
  import Cover from '../../lib/components/Cover.svelte';
  import { hideKeyboard } from '../../lib/keyboard.ts';
  import { oneOf } from '../../lib/lookup.ts';
  import { BoardSearch, describeEdition, type BoardResult } from './board-search.svelte.ts';

  const { busy, run, onadd }: {
    busy: boolean;
    /** Runs a task and shows what it answers, or why it failed. */
    run: (task: () => Promise<string>) => Promise<void>;
    onadd: (found: Awaited<ReturnType<BoardSearch['read']>>) => Promise<string>;
  } = $props();

  const board = new BoardSearch();
  let text = $state('');
  let added = $state.raw<readonly string[]>([]);
  const isAdded = $derived(oneOf(added));

  function search(event: SubmitEvent) {
    event.preventDefault();
    hideKeyboard();
    added = [];
    void run(async () => {
      await board.find(text);
      return '';
    });
  }

  const add = (result: BoardResult) =>
    run(async () => {
      const message = await onadd(await board.read(result));
      added = [...added, result.bggId];
      return message;
    });
</script>

<form class="grid grid-cols-1 gap-3" onsubmit={search}>
  <label class="field">
    Nombre del juego de mesa
    <input class="input" type="search" bind:value={text} minlength="2" maxlength="80" autocomplete="off" enterkeyhint="search" required />
    <span class="hint">Si no sale en español, prueba con su nombre en inglés.</span>
  </label>
  <button class="btn justify-self-start" disabled={busy}>{busy ? 'Un momento…' : 'Buscar'}</button>
</form>
{#if board.results?.length === 0}
  <p>No hay resultados. Puedes escribirlo tú eligiendo «Escribirlo yo».</p>
{:else if board.results}
  <ul class="grid grid-cols-1 gap-3">
    {#each board.results as result (result.bggId)}
      {const edition = $derived(describeEdition(result))}
      {const done = $derived(isAdded(result.bggId))}
      <li class="grid grid-cols-[4rem_1fr_auto] items-center gap-3">
        <Cover game={{ title: result.title, cover_url: board.detailsOf(result.bggId)?.cover_url ?? null }} />
        <span class="min-w-0">
          <span class="block font-semibold break-words">{result.title}</span>
          {#if edition}<span class="hint block">{edition}</span>{/if}
        </span>
        <button
          class="btn btn-quiet"
          disabled={busy || done}
          aria-label="{done ? 'Añadido' : 'Añadir'} {result.title}{edition && `, ${edition.toLowerCase()}`}"
          onclick={() => add(result)}
        >
          {done ? 'Añadido' : 'Añadir'}
        </button>
      </li>
    {/each}
  </ul>
{/if}
<BggCredit />
