<script lang="ts">
  import { computeCompetitiveStats, computeFamilyStats, listMyMatches } from '@gamebox/core';
  import { activity } from '../../lib/activity.svelte.ts';
  import { library } from '../../lib/library.svelte.ts';
  import { plays } from '../../lib/plays.svelte.ts';
  import { preferences } from '../../lib/preferences.svelte.ts';
  import { session } from '../../lib/session.svelte.ts';
  import Chip from '../../lib/components/Chip.svelte';
  import Bars from './Bars.svelte';
  import EloTrend from './EloTrend.svelte';
  import { countLabel, formatMinutes } from '../../lib/labels.ts';
  import { findHabits, listCompanions, listPlayedGames, listPlayers, playsByMonth } from './summary.ts';
  import Months from './Months.svelte';
  import { gameHash } from '../../lib/game-link.ts';
  import Tile from './Tile.svelte';
  import { viewHash } from './view.ts';
  import { formatNumber, joinWords } from '../../lib/formats.ts';

  const RESCUE_SHOWN = 6;
  const TRENDS_SHOWN = 4;
  const COMPANIONS_SHOWN = 5;
  const WEEKDAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

  const { myId }: { myId: string } = $props();

  // svelte-ignore state_referenced_locally
  let personId = $state(myId);
  /** Until someone chooses, the mode of the app decides. */
  let chosen = $state<boolean | null>(null);
  const isCompetitive = $derived(chosen ?? preferences.uiMode === 'advanced');

  const sessions = $derived(plays.sessions ?? []);
  const people = $derived(
    listPlayers(sessions, { id: myId, name: session.profile?.display_name ?? 'Yo' }),
  );
  const person = $derived(people.find(({ id }) => id === personId) ?? people[0]);
  const isMe = $derived(person?.id === myId);
  const played = $derived(listMyMatches(sessions, person?.id ?? myId));
  // Each one is worked out only if it is on the screen.
  const family = $derived(computeFamilyStats(played, library.items ?? [], person?.id ?? myId));
  const competitive = $derived(computeCompetitiveStats(played, activity.ratings, person?.id ?? myId));
  const titles = $derived(new Map(listPlayedGames(sessions).map(({ id, title }) => [id, title])));
  const nameOf = (gameId: string) =>
    library.catalog.games.get(gameId)?.title ?? titles.get(gameId) ?? 'Un juego que no puedes ver';
  const months = $derived(playsByMonth(sessions, person?.id ?? myId, new Date()));
  const companions = $derived(listCompanions(sessions, person?.id ?? myId).slice(0, COMPANIONS_SHOWN));
  const habits = $derived(findHabits(sessions, person?.id ?? myId, new Date()));
  const anniversary = $derived(habits?.onThisDay[0]);
  const sinceLast = $derived(
    habits && (habits.daysSinceLast === 0 ? 'Hoy' : habits.daysSinceLast === 1 ? 'Ayer' : `Hace ${habits.daysSinceLast} días`),
  );
  let showsAllRescue = $state(false);
</script>

{#if plays.sessions === null}
  <p class="text-muted" role="status">Abriendo tus partidas…</p>
{:else if sessions.length === 0}
  <div class="panel grid max-w-xl justify-items-start gap-3">
    <h2>Todavía no hay partidas</h2>
    <p>Apunta la próxima al terminar: se tarda diez segundos y funciona sin conexión.</p>
    <a class="btn" href={viewHash({ name: 'new' })}>Apuntar la primera</a>
  </div>
{:else}
  <div class="mb-4 flex flex-wrap items-end justify-between gap-3">
    <label class="field w-full max-w-xs">
      De quién
      <select class="input" bind:value={personId}>
        {#each people as { id, name } (id)}<option value={id}>{id === myId ? `${name} (yo)` : name}</option>{/each}
      </select>
    </label>
    <div class="flex gap-2" role="group" aria-label="Tipo de estadísticas">
      <Chip pressed={!isCompetitive} onclick={() => (chosen = false)}>Familiar</Chip>
      <Chip pressed={isCompetitive} onclick={() => (chosen = true)}>Competitiva</Chip>
    </div>
  </div>

  {#if !isCompetitive}
    <div class="grid gap-4">
      <dl class="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Tile label="Partidas" value={String(family.totalPlays)} />
        <Tile label="Tiempo jugando" value={formatMinutes(family.minutes)} />
        <Tile
          label="Juegos distintos"
          value={String(family.uniqueGames)}
          hint={family.noveltyStreak > 1 ? `Las últimas ${family.noveltyStreak} partidas, a juegos nuevos` : ''}
        />
        <Tile label="En equipo" value={family.coopPercent === null ? 'Sin datos' : `${family.coopPercent} %`} hint="de las partidas" />
      </dl>
      {#if habits}
        <dl class="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <Tile label="Última partida" value={sinceLast ?? ''} />
          <Tile label="Semanas seguidas" value={String(habits.weeksInARow)} hint="con alguna partida" />
          {#if habits.weekday !== null}<Tile label="Día favorito" value={WEEKDAYS[habits.weekday] ?? ''} />{/if}
        </dl>
      {/if}
      {#if anniversary}
        <p class="notice-box">
          Tal día como hoy, en {new Date(anniversary.played_at).getFullYear()},
          {isMe ? 'jugaste' : 'jugó'} a <strong>{anniversary.game?.title ?? 'un juego que no puedes ver'}</strong>
          con {anniversary.participants.length === 1 ? 'nadie más' : joinWords(anniversary.participants.filter(({ profile_id }) => profile_id !== person?.id).map(({ name }) => name))}.
        </p>
      {/if}
      <div class="grid items-start gap-4 lg:grid-cols-2">
        <section class="panel grid gap-3" aria-labelledby="months-title">
          <h2 id="months-title">El último año</h2>
          <Months {months} />
        </section>
        {#if companions.length > 0}
          <section class="panel grid gap-3" aria-labelledby="people-title">
            <h2 id="people-title">{isMe ? 'Con quién juegas más' : 'Con quién juega más'}</h2>
            <Bars
              label="Partidas juntos"
              max={companions[0]?.plays ?? 1}
              rows={companions.map(({ id, name, plays: total }) => ({
                id,
                name: id === myId ? 'Yo' : name,
                value: total,
                text: String(total),
                detail: '',
              }))}
            />
          </section>
        {/if}
        <section class="panel grid gap-3" aria-labelledby="fun-title">
          <h2 id="fun-title">Los que más gustan</h2>
          {#if family.topByFun.length > 0}
            <Bars
              label="Diversión media de 1 a 5"
              max={5}
              rows={family.topByFun.map(({ gameId, fun, plays: total }) => ({
                id: gameId,
                name: nameOf(gameId),
                value: fun,
                text: `${formatNumber(fun, 'tenths')} de 5`,
                detail: countLabel(total, 'partida', 'partidas'),
              }))}
            />
          {:else}
            <p class="text-muted">
              {isMe ? 'Di cuánto te gusta cada partida y saldrán aquí.' : 'Aún no ha valorado ninguna partida.'}
            </p>
          {/if}
        </section>
        {#if isMe && family.toRescue.length > 0}
          <section class="panel grid gap-3" aria-labelledby="rescue-title">
            <h2 id="rescue-title">Esperan su primera partida</h2>
            <ul class="flex flex-wrap gap-2">
              {#each family.toRescue.slice(0, showsAllRescue ? undefined : RESCUE_SHOWN) as gameId (gameId)}
                <li><a class="btn btn-quiet py-1 text-left" href={gameHash(gameId)}>{nameOf(gameId)}</a></li>
              {/each}
            </ul>
            {#if !showsAllRescue && family.toRescue.length > RESCUE_SHOWN}
              <button type="button" class="btn btn-quiet justify-self-start" onclick={() => (showsAllRescue = true)}>
                Ver los otros {family.toRescue.length - RESCUE_SHOWN}
              </button>
            {/if}
          </section>
        {/if}
      </div>
    </div>
  {:else}
    <div class="grid gap-4">
      <dl class="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Tile label="Partidas competitivas" value={String(competitive.gamesPlayed)} />
        <Tile
          label="Victorias"
          value={competitive.winPercent === null ? 'Sin datos' : `${competitive.winPercent} %`}
          hint={countLabel(competitive.wins, 'ganada', 'ganadas')}
        />
        <Tile label="Racha actual" value={String(competitive.currentStreak)} hint="victorias seguidas" />
        <Tile label="Mejor racha" value={String(competitive.bestStreak)} hint="victorias seguidas" />
      </dl>
      {#if competitive.byGame.length === 0}
        <p class="text-muted">
          El Elo aparece con la primera partida competitiva en la que sepamos quién ganó.
        </p>
      {:else}
        <section class="panel overflow-x-auto" aria-labelledby="elo-title">
          <h2 id="elo-title" class="mb-3">Elo por juego</h2>
          <table class="w-full">
            <caption class="sr-only">Elo, partidas, victorias y mejor racha en cada juego</caption>
            <thead>
              <tr>
                <th scope="col">Juego</th><th scope="col">Elo</th><th scope="col">Partidas</th>
                <th scope="col">Victorias</th><th scope="col">Racha</th>
              </tr>
            </thead>
            <tbody>
              {#each competitive.byGame as row (row.gameId)}
                <tr>
                  <th scope="row">{nameOf(row.gameId)}</th>
                  <td class="font-bold">{row.elo}</td>
                  <td>{row.gamesPlayed}</td>
                  <td>{row.winPercent} %</td>
                  <td>{row.bestStreak}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </section>
        <div class="grid gap-4 lg:grid-cols-2">
          {#each competitive.byGame.filter(({ trend }) => trend.length > 1).slice(0, TRENDS_SHOWN) as { gameId, trend } (gameId)}
            <div class="panel min-w-0"><EloTrend title={nameOf(gameId)} {trend} /></div>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
{/if}

<style>
  th,
  td {
    padding: 0.5rem 0 0.5rem 0.5rem;
    text-align: right;
  }

  th:first-child {
    padding-left: 0;
    text-align: left;
  }

  td {
    font-family: var(--font-data);
    font-size: 1.0625rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    word-spacing: -0.3em;
  }

  thead th {
    color: var(--muted);
    font-size: 0.875rem;
    font-weight: 400;
  }

  tbody tr {
    border-top: 1px solid var(--ink);
  }
</style>
