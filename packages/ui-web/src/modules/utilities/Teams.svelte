<script lang="ts">
  import { balanceTeams, type TeamPlayer, type TeamSplit } from '@gamebox/core/table/teams';
  import { activity } from '../../lib/activity.svelte.ts';
  import Chip from '../../lib/components/Chip.svelte';
  import NameList from '../../lib/components/NameList.svelte';
  import Switch from '../../lib/components/Switch.svelte';
  import ToolHeader from '../../lib/components/ToolHeader.svelte';
  import { effects } from '../../lib/effects.svelte.ts';
  import { readNames, saveNames } from '../../lib/names.ts';
  import { loadPeople, type Person } from '../../lib/people.ts';
  import { toggle } from '../../lib/players.ts';
  import { session } from '../../lib/session.svelte.ts';
  import { WHEEL_COLORS } from '../../lib/tiebreak.ts';
  import { share } from '../../lib/share.ts';
  import { averageElo } from './elo.ts';
  import Stepper from '../../lib/components/Stepper.svelte';

  let names = $state.raw<string[]>([]);
  let people = $state.raw<readonly Person[]>([]);
  let chosenIds = $state.raw<string[]>([]);
  let teamCount = $state(2);
  let usesElo = $state(false);
  let split = $state.raw<TeamSplit | null>(null);
  const ready = readNames().then((known) => (names = known));

  $effect(() => {
    const { profile } = session;
    if (!profile) return;
    const stop = activity.connect();
    loadPeople(profile.id).then(
      (rows) => (people = [{ id: profile.id, name: profile.display_name, isGhost: false }, ...rows]),
      (error: unknown) => console.warn('People not available', error),
    );
    return stop;
  });

  const elos = $derived(averageElo(activity.ratings));
  const players = $derived<TeamPlayer[]>([
    ...people.filter(({ id }) => chosenIds.includes(id)).map(({ id, name }) => ({ id, name, elo: elos.get(id) ?? null })),
    ...names.map((name, index) => ({ id: `s${index}`, name: name.trim() || `Jugador ${index + 1}`, elo: null })),
  ]);
  const most = $derived(Math.max(2, Math.min(8, players.length)));

  const shareTeams = ({ teams }: TeamSplit) =>
    void share({
      title: 'Equipos',
      text: teams.map(({ players: team }, index) => `Equipo ${index + 1}: ${team.map(({ name }) => name).join(', ')}`).join('\n'),
    });

  function deal() {
    split = balanceTeams(players, Math.min(teamCount, most), usesElo ? 'elo' : 'random', Math.random);
    if (names.length > 0) void saveNames(names);
    effects.play('roll');
  }
</script>

<ToolHeader title="Equipos" area="mesa" />

{#await ready then}
  <div class="grid gap-4 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] lg:items-start">
    <section class="panel grid gap-5" aria-label="Quién juega">
      {#if people.length > 0}
        <div>
          <h2 class="mb-2 text-lg">Tu gente</h2>
          <div class="flex flex-wrap gap-2">
            {#each people as { id, name } (id)}
              <Chip pressed={chosenIds.includes(id)} onclick={() => (chosenIds = toggle(chosenIds, id))}>
                {name}{usesElo && elos.has(id) ? ` (${elos.get(id)})` : ''}
              </Chip>
            {/each}
          </div>
        </div>
      {/if}
      <NameList {names} label={people.length > 0 ? 'Más jugadores' : 'Jugadores'} min={0} onchange={(next) => (names = next)} />
      <Stepper label="Cuántos equipos" value={Math.min(teamCount, most)} min={2} max={most} onchange={(count) => (teamCount = count)} />
      {#if elos.size > 0}
        <Switch
          label="Equilibrar por nivel"
          hint="Usa el Elo de vuestras partidas. A quien no tiene se le cuenta el inicial."
          checked={usesElo}
          onchange={(checked) => (usesElo = checked)}
        />
      {/if}
      <button type="button" class="btn min-h-14 text-lg" disabled={players.length < 2} onclick={deal}>
        {split ? 'Repartir otra vez' : 'Repartir'}
      </button>
    </section>

    <section aria-live="polite" aria-label="Equipos repartidos">
      {#key split}
        {#if split}
          <div class="grid gap-3 sm:grid-cols-2">
            {#each split.teams as team, index (index)}
              {const color = $derived(WHEEL_COLORS[index % WHEEL_COLORS.length] ?? WHEEL_COLORS[0])}
              <article class="team" style:background={color.face} style:color={color.ink} style:--delay="{index * 60}ms">
                <h2>Equipo {index + 1}</h2>
                <ul class="grid gap-1 text-lg">
                  {#each team.players as { id, name } (id)}<li class="break-words">{name}</li>{/each}
                </ul>
                {#if usesElo}<p class="text-sm font-semibold">Elo medio {team.averageElo}</p>{/if}
              </article>
            {/each}
          </div>
          <button type="button" class="btn btn-quiet mt-4" onclick={() => split && shareTeams(split)}>Compartir los equipos</button>
          {#if usesElo}<p class="hint mt-3">Diferencia entre equipos: {split.difference} puntos.</p>{/if}
        {/if}
      {/key}
    </section>
  </div>
{/await}

<style>
  .team {
    display: grid;
    align-content: start;
    gap: 0.5rem;
    padding: 1.125rem;
    border-radius: var(--radius);
    animation: deal 300ms var(--delay) var(--ease-out) both;
  }

  @keyframes deal {
    from {
      opacity: 0;
      transform: translateY(1.5rem) rotate(-2deg);
    }
  }
</style>
