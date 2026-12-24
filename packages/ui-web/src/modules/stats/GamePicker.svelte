<script lang="ts">
  import { normalizeTitle, type PlayedGame } from '@gamebox/core';
  import Cover from '../../lib/components/Cover.svelte';
  import { library } from '../../lib/library.svelte.ts';
  import { toPlayedGame } from '../../lib/play-draft.ts';
  import { plays } from '../../lib/plays.svelte.ts';

  const PAGE = 6;
  let shown = $state(PAGE);

  const { game, onpick }: { game: PlayedGame | null; onpick: (game: PlayedGame | null) => void } =
    $props();

  let query = $state('');
  /** Any game of my libraries. An expansion that needs its base game is played as the base game. */
  const games = $derived(
    [...library.catalog.games.values()].filter(
      ({ parent_game_id, standalone_playable }) => parent_game_id === null || standalone_playable,
    ),
  );
  const recent = $derived([...new Set((plays.sessions ?? []).map(({ game_id }) => game_id))]);
  const found = $derived.by(() => {
    const wanted = normalizeTitle(query);
    if (wanted) {
      return games
        .filter(({ normalized_title }) => normalized_title.includes(wanted))
        .sort((a, b) => a.title.length - b.title.length || a.title.localeCompare(b.title, 'es'));
    }
    const last = recent.flatMap((id) => games.find((other) => other.id === id) ?? []);
    const rest = games
      .filter(({ id }) => !recent.includes(id))
      .sort((a, b) => a.title.localeCompare(b.title, 'es'));
    return [...last, ...rest];
  });
</script>

{#if game}
  <div class="flex items-center gap-4">
    <div class="w-16 flex-none text-[0.5rem]">
      <Cover {game} />
    </div>
    <div class="grid min-w-0 justify-items-start gap-2">
      <p class="text-xl leading-tight font-semibold break-words">{game.title}</p>
      <button type="button" class="btn btn-quiet" onclick={() => onpick(null)}>Cambiar de juego</button>
    </div>
  </div>
{:else}
  <label class="field">
    ¿A qué habéis jugado?
    <input
      class="input"
      type="search"
      bind:value={query}
      oninput={() => (shown = PAGE)}
      placeholder="Busca entre tus juegos"
      autocomplete="off"
      onkeydown={(event) => {
        // The first result is what people expect, not sending the form.
        if (event.key !== 'Enter') return;
        event.preventDefault();
        if (found[0] && query) onpick(toPlayedGame(found[0]));
      }}
    />
  </label>
  {#if found.length > 0}
    <ul class="grid grid-cols-3 gap-3 sm:grid-cols-6" aria-label="Juegos">
      {#each found.slice(0, shown) as option (option.id)}
        <li>
          <button
            type="button"
            class="block w-full cursor-pointer text-[0.625rem]"
            onclick={() => onpick(toPlayedGame(option))}
          >
            <Cover game={option} />
            <span class="mt-1.5 line-clamp-2 text-left text-sm leading-tight font-semibold break-words">{option.title}</span>
          </button>
        </li>
      {/each}
    </ul>
    {#if found.length > shown}
      <button type="button" class="btn btn-quiet justify-self-start" onclick={() => (shown += PAGE * 2)}>
        Ver más juegos
      </button>
    {/if}
  {:else}
    <p class="hint">
      {games.length === 0 ? 'Todavía no hay juegos en tu biblioteca.' : 'Ninguno de tus juegos se llama así.'}
      <a class="font-semibold underline underline-offset-4" href="#/biblioteca">Añádelo a la biblioteca</a>
      y vuelve.
    </p>
  {/if}
{/if}
