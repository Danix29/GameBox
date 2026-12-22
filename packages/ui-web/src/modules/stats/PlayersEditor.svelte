<script lang="ts">
  import { SESSION_PLAYERS_MAX } from '@gamebox/core';
  import Chip from '../../lib/components/Chip.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import type { Circle } from '../../lib/people.ts';
  import { makeRow, togglePeople, type PlayerRow } from './form.ts';

  const {
    me,
    circle,
    groupId,
    players,
    onchange,
    ongroup,
  }: {
    me: { id: string; name: string };
    circle: Circle | null;
    groupId: string | null;
    players: readonly PlayerRow[];
    onchange: (players: PlayerRow[]) => void;
    ongroup: (groupId: string | null) => void;
  } = $props();

  let guest = $state('');

  const people = $derived([{ ...me, name: 'Yo' }, ...(circle?.people ?? [])]);
  const isIn = (id: string) => players.some(({ profileId }) => profileId === id);
  /** Neither me nor anyone I can choose: guests and people who are no longer around. */
  const others = $derived(
    players.filter(({ profileId }) => !people.some(({ id }) => id === profileId)),
  );
  const isFull = $derived(players.length >= SESSION_PLAYERS_MAX);
  const remove = (key: string) => onchange(players.filter((player) => player.key !== key));

  const toggle = (person: { id: string; name: string }) =>
    onchange(togglePeople(players, [person.id === me.id ? me : person]));

  function toggleGroup({ id, memberIds }: Circle['groups'][number]) {
    if (id === groupId) {
      ongroup(null);
      return;
    }
    ongroup(id);
    const missing = [me, ...(circle?.people ?? [])].filter(
      (person) => memberIds.includes(person.id) && !isIn(person.id),
    );
    if (missing.length > 0) onchange(togglePeople(players, missing).slice(0, SESSION_PLAYERS_MAX));
  }

  function addGuest() {
    const name = guest.trim();
    if (!name || isFull) return;
    onchange([...players, makeRow({ profileId: null, name })]);
    guest = '';
  }
</script>

<fieldset class="grid gap-3">
  <legend class="mb-2 font-display text-lg font-semibold">¿Quién ha jugado?</legend>
  {#if circle && circle.groups.length > 0}
    <div class="flex flex-wrap gap-2" role="group" aria-label="Grupo de la partida">
      {#each circle.groups as group (group.id)}
        <Chip pressed={group.id === groupId} onclick={() => toggleGroup(group)}>
          <Icon name="people" size={18} />
          <span class="truncate">{group.name}</span>
        </Chip>
      {/each}
    </div>
  {/if}
  <div class="flex flex-wrap gap-2" role="group" aria-label="Personas">
    {#each people as person (person.id)}
      <Chip pressed={isIn(person.id)} onclick={() => (isFull && !isIn(person.id) ? undefined : toggle(person))}>
        <span class="truncate">{person.name}</span>
      </Chip>
    {/each}
    {#each others as player (player.key)}
      <Chip pressed onclick={() => remove(player.key)}>
        <span class="truncate">{player.name}</span>
        <Icon name="close" size={12} />
        <span class="sr-only">(pulsa para quitar)</span>
      </Chip>
    {/each}
  </div>
  <div class="flex max-w-md items-end gap-2">
    <label class="field flex-1">
      Alguien más
      <input
        class="input"
        bind:value={guest}
        maxlength="40"
        placeholder="Nombre de quien no usa GameBox"
        autocomplete="off"
        onkeydown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          addGuest();
        }}
      />
    </label>
    <button type="button" class="btn btn-quiet" disabled={!guest.trim() || isFull} onclick={addGuest}>
      Añadir
    </button>
  </div>
  {#if isFull}<p class="hint" role="status">No caben más de {SESSION_PLAYERS_MAX} personas.</p>{/if}
</fieldset>
