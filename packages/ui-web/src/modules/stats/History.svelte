<script lang="ts">
  import { activity } from '../../lib/activity.svelte.ts';
  import { loadGroups } from '../../lib/people.ts';
  import { plays } from '../../lib/plays.svelte.ts';
  import { preferences } from '../../lib/preferences.svelte.ts';
  import { session as account } from '../../lib/session.svelte.ts';
  import { wantedGame } from '../../lib/game-link.ts';
  import { formatDate } from '../../lib/formats.ts';
  import { countLabel, formatMinutes } from '../../lib/labels.ts';
  import GameCard from './GameCard.svelte';
  import SessionCard from './SessionCard.svelte';
  import { filterSessions, groupByMonth, listPlayedGames, listPlayers, listYears, NO_FILTER } from './summary.ts';
  import { viewHash } from './view.ts';
  import { whenNear } from '../../lib/near.ts';
  import { downloadMatches } from './export.ts';
  import { runtime } from '../../lib/native/runtime.ts';

  const PAGE = 20;

  const { myId }: { myId: string } = $props();

  /** The sheet of a game leads here with it already chosen. */
  let filter = $state({ ...NO_FILTER, gameId: wantedGame(location.hash) });
  const isFiltered = $derived(Object.values(filter).some((value) => value !== ''));
  let limit = $state(PAGE);
  /** Attached again with each page, in case the next one does not fill the screen either. */
  const grow = (shown: number) => whenNear(() => (limit = shown + PAGE));
  let groups = $state.raw<readonly { id: string; name: string }[]>([]);

  const sessions = $derived(plays.sessions ?? []);
  const games = $derived(listPlayedGames(sessions));
  const game = $derived(games.find(({ id }) => id === filter.gameId));
  const people = $derived(
    listPlayers(sessions, { id: myId, name: account.profile?.display_name ?? 'Yo' }),
  );
  const found = $derived(filterSessions(sessions, filter));
  const years = $derived(listYears(sessions));
  const minutes = $derived(found.reduce((total, { duration_actual_min }) => total + (duration_actual_min ?? 0), 0));
  const isAdvanced = $derived(preferences.uiMode === 'advanced');

  loadGroups().then(
    (list) => (groups = list),
    (error: unknown) => console.warn('No groups to filter by', error),
  );
</script>

{#if plays.sessions === null}
  <p class="text-muted" role="status">Abriendo tus partidas…</p>
{:else if sessions.length === 0}
  <div class="panel grid max-w-xl justify-items-start gap-3">
    <h2>El historial está vacío</h2>
    <p>Aquí saldrán tus partidas y las que apunten tus amistades contigo.</p>
    <a class="btn" href={viewHash({ name: 'new' })}>Apuntar partida</a>
  </div>
{:else}
  <label class="mb-3 block">
    <span class="sr-only">Buscar en el historial</span>
    <input
      class="input"
      type="search"
      placeholder="Juego, persona o notas"
      bind:value={filter.text}
      oninput={() => (limit = PAGE)}
      autocomplete="off"
      spellcheck="false"
    />
  </label>
  <form
    class="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4"
    aria-label="Filtrar el historial"
    onsubmit={(event) => event.preventDefault()}
    onchange={() => (limit = PAGE)}
  >
    <label class="field">
      Juego
      <select class="input" bind:value={filter.gameId}>
        <option value="">Todos</option>
        {#each games as { id, title } (id)}<option value={id}>{title}</option>{/each}
      </select>
    </label>
    <label class="field">
      Persona
      <select class="input" bind:value={filter.personId}>
        <option value="">Cualquiera</option>
        {#each people as { id, name } (id)}<option value={id}>{id === myId ? 'Yo' : name}</option>{/each}
      </select>
    </label>
    {#if years.length > 1}
      <label class="field">
        Año
        <select class="input" bind:value={filter.year}>
          <option value="">Todos</option>
          {#each years as year (year)}<option value={year}>{year}</option>{/each}
        </select>
      </label>
    {/if}
    {#if isAdvanced || filter.mode}
      <label class="field">
        Tipo
        <select class="input" bind:value={filter.mode}>
          <option value="">Todas</option>
          <option value="versus">Competitivas</option>
          <option value="coop">Cooperativas</option>
        </select>
      </label>
    {/if}
    {#if groups.length > 0}
      <label class="field">
        Grupo
        <select class="input" bind:value={filter.groupId}>
          <option value="">Todos</option>
          {#each groups as { id, name } (id)}<option value={id}>{name}</option>{/each}
        </select>
      </label>
    {/if}
  </form>

  <div class="grid gap-3">
    {#if game}<GameCard {game} {sessions} ratings={activity.ratings} />{/if}
    <div class="flex min-h-11 flex-wrap items-center justify-between gap-3">
      <p class="hint" role="status">{countLabel(found.length, 'partida', 'partidas')}{minutes > 0 ? `, ${formatMinutes(minutes)} jugando` : ''}</p>
      <div class="flex flex-wrap gap-2">
        {#if isFiltered}
          <button type="button" class="btn btn-quiet" onclick={() => (filter = { ...NO_FILTER })}>Quitar filtros</button>
        {/if}
        {#if found.length > 0 && runtime !== 'android'}
          <button type="button" class="btn btn-quiet" onclick={() => downloadMatches(found)}>Descargar</button>
        {/if}
      </div>
    </div>
    {#if found.length === 0}<p>Ninguna partida encaja con esta búsqueda.</p>{/if}
    {#each groupByMonth(found.slice(0, limit)) as group (group.key)}
      <section class="grid gap-3" aria-labelledby="month-{group.key}">
        <h2 id="month-{group.key}" class="mt-2 first-letter:uppercase">{formatDate(group.month, 'month')}</h2>
        <ol class="grid gap-3 lg:grid-cols-2 lg:items-start">
          {#each group.sessions as session (session.client_id ?? session.id)}
            <li><SessionCard {session} {myId} isDetailed={isAdvanced} /></li>
          {/each}
        </ol>
      </section>
    {/each}
    {#if found.length > limit}
      <button type="button" class="btn btn-quiet justify-self-start" {@attach grow(limit)} onclick={() => (limit += PAGE)}>
        Ver más ({found.length - limit})
      </button>
    {/if}
  </div>
{/if}
