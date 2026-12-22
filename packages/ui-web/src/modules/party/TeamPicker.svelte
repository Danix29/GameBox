<script lang="ts">
  import type { Seat } from '@gamebox/core/table/seats';
  import { shuffle } from '@gamebox/core/random';
  import Stepper from '../../lib/components/Stepper.svelte';
  import { TEAM_COLORS, teamName } from './team-colors.ts';

  const {
    players,
    teams,
    max,
    hasSpymaster,
    onchange,
  }: {
    players: readonly Seat[];
    teams: readonly (readonly string[])[];
    max: number;
    /** Codenames: the first of each team gives the clues. */
    hasSpymaster: boolean;
    onchange: (teams: string[][], count: number) => void;
  } = $props();

  const nameOf = (id: string) => players.find((player) => player.id === id)?.name ?? '';
  const without = (id: string) => teams.map((team) => team.filter((other) => other !== id));

  const move = (id: string, to: number) =>
    onchange(without(id).map((team, index) => (index === to ? [...team, id] : team)), teams.length);
  const lead = (id: string) =>
    onchange(teams.map((team) => (team.includes(id) ? [id, ...team.filter((other) => other !== id)] : [...team])), teams.length);

  function mix() {
    const ids = shuffle(teams.flat(), Math.random);
    onchange(teams.map((_, team) => ids.filter((__, index) => index % teams.length === team)), teams.length);
  }
</script>

<fieldset class="grid gap-3">
  <legend class="mb-2 font-display text-lg font-semibold">Equipos</legend>
  {#if max > 2}
    <Stepper label="Cuántos" value={teams.length} min={2} {max} onchange={(count) => onchange(teams.map((team) => [...team]), count)} />
  {/if}
  <div class="grid gap-2 sm:grid-cols-2">
    {#each teams as team, index (index)}
      {const color = $derived(TEAM_COLORS[index % TEAM_COLORS.length] ?? TEAM_COLORS[0])}
      <section class="team" style:--team={color.face} aria-label={teamName(index)}>
        <h3 class="text-base">{teamName(index)}</h3>
        <ul class="grid gap-1.5">
          {#each team as id, position (id)}
            <li class="flex items-center gap-1">
              <span class="min-w-0 flex-1 break-words">{nameOf(id)}{hasSpymaster && position === 0 ? ', da las pistas' : ''}</span>
              {#if hasSpymaster && position > 0}
                <button type="button" class="btn btn-quiet px-3 text-sm" onclick={() => lead(id)}>Dar pistas</button>
              {/if}
              <button
                type="button"
                class="btn btn-quiet px-3 text-sm"
                aria-label="Pasar a {nameOf(id)} al {teamName((index + 1) % teams.length)}"
                onclick={() => move(id, (index + 1) % teams.length)}
              >
                Cambiar
              </button>
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  </div>
  <button type="button" class="btn btn-quiet justify-self-start" onclick={mix}>Mezclar equipos</button>
</fieldset>

<style>
  .team {
    display: grid;
    align-content: start;
    gap: 0.5rem;
    padding: 0.75rem;
    border: 2px solid var(--line);
    border-top: 10px solid var(--team);
    border-radius: 1rem;
  }
</style>
