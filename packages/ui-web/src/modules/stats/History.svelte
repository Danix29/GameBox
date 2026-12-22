<script lang="ts">
  import { activity } from '../../lib/activity.svelte.ts';
  import { listGroups } from '../../lib/api.ts';
  import { plays } from '../../lib/plays.svelte.ts';
  import { preferences } from '../../lib/preferences.svelte.ts';
  import { session as account } from '../../lib/session.svelte.ts';
  import GameCard from './GameCard.svelte';
  import SessionCard from './SessionCard.svelte';
  import { filterSessions, listPlayedGames, listPlayers, NO_FILTER } from './summary.ts';
  import { viewHash } from './view.ts';

  const PAGE = 20;

  const { myId }: { myId: string } = $props();

  let filter = $state({ ...NO_FILTER });
  let limit = $state(PAGE);
  let groups = $state.raw<readonly { id: string; name: string }[]>([]);

  const sessions = $derived(plays.sessions ?? []);
  const games = $derived(listPlayedGames(sessions));
  const game = $derived(games.find(({ id }) => id === filter.gameId));
  const people = $derived(
    listPlayers(sessions, { id: myId, name: account.profile?.display_name ?? 'Yo' }),
  );
  const found = $derived(filterSessions(sessions, filter));
  const isAdvanced = $derived(preferences.uiMode === 'advanced');

  listGroups().then(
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
    <p class="hint" role="status">{found.length === 1 ? '1 partida' : `${found.length} partidas`}</p>
    <ol class="grid gap-3 lg:grid-cols-2 lg:items-start">
      {#each found.slice(0, limit) as session (session.client_id ?? session.id)}
        <li><SessionCard {session} {myId} isDetailed={isAdvanced} /></li>
      {/each}
    </ol>
    {#if found.length > limit}
      <button type="button" class="btn btn-quiet justify-self-start" onclick={() => (limit += PAGE)}>
        Ver más ({found.length - limit})
      </button>
    {/if}
  </div>
{/if}
