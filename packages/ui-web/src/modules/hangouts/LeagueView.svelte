<script lang="ts">
  import { rankLeague, type Bracket, type TournamentMatch } from '@gamebox/core/hangouts/tournament';

  const { bracket, onpick }: { bracket: Bracket; onpick: (match: TournamentMatch) => void } = $props();

  const table = $derived(rankLeague(bracket));
  const rounds = $derived(
    Array.from({ length: bracket.matches.at(-1)?.round ?? 0 }, (_, index) => bracket.matches.filter(({ round }) => round === index + 1)),
  );
  const nameOf = (id: string | null) => bracket.players.find((player) => player.id === id)?.name ?? '';
</script>

<div class="grid gap-5 lg:grid-cols-2 lg:items-start">
  <section class="panel overflow-x-auto p-0" aria-label="Clasificación">
    <table>
      <thead>
        <tr>
          <th scope="col"><span class="sr-only">Puesto</span></th>
          <th scope="col">Clasificación</th>
          <th scope="col"><abbr title="Jugados">J</abbr></th>
          <th scope="col"><abbr title="Ganados">G</abbr></th>
          <th scope="col"><abbr title="Empatados">E</abbr></th>
          <th scope="col"><abbr title="Perdidos">P</abbr></th>
          <th scope="col">Dif</th>
          <th scope="col">Pts</th>
        </tr>
      </thead>
      <tbody>
        {#each table as row, index (row.player.id)}
          <tr>
            <td>{index + 1}</td>
            <th scope="row" class="max-w-36 truncate">{row.player.name}</th>
            <td>{row.played}</td><td>{row.won}</td><td>{row.drawn}</td><td>{row.lost}</td>
            <td>{row.scored - row.conceded}</td>
            <td class="font-bold">{row.points}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </section>

  <div class="grid gap-4">
    {#each rounds as matches, index (index)}
      <section>
        <h3 class="mb-2">Jornada {index + 1}</h3>
        <ul class="grid gap-2">
          {#each matches as match (match.id)}
            <li>
              <button type="button" class="match" onclick={() => onpick(match)}>
                <span class="truncate text-right">{nameOf(match.home)}</span>
                <strong class="tabular-nums">{match.home_score === null ? '–' : `${match.home_score} – ${match.away_score}`}</strong>
                <span class="truncate text-left">{nameOf(match.away)}</span>
              </button>
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  </div>
</div>

<style>
  table {
    width: 100%;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }

  td,
  th {
    padding: 0.625rem 0.5rem;
    text-align: center;
  }

  /* The name of each one. */
  tr > :nth-child(2) {
    text-align: left;
  }

  abbr {
    text-decoration: none;
  }

  tbody tr {
    border-top: 1px solid var(--line);
  }

  .match {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 0.75rem;
    width: 100%;
    min-height: var(--control);
    padding-inline: 0.875rem;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--surface);
    cursor: pointer;
  }
</style>
