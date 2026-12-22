<script lang="ts">
  import Icon from '../../lib/components/Icon.svelte';
  import Chip from '../../lib/components/Chip.svelte';
  import GuestForm from '../../lib/components/GuestForm.svelte';
  import type { GameNight } from './night.svelte.ts';
  import { GUESTS_MAX, PLAYERS_MAX } from './setup.ts';
  import { WHEEL_COLORS } from '../../lib/tiebreak.ts';

  const MEEPLES_MAX = 10;

  const { night }: { night: GameNight } = $props();

  let isAddingGuest = $state(false);

  const { setup, players, circle } = $derived(night);
  const named = $derived(night.participants.length);
  const groups = $derived(circle?.groups ?? []);
  const isGroupSelected = (memberIds: readonly string[]) =>
    setup.includesMe &&
    memberIds.every((id) => id === night.myId || setup.personIds.includes(id));
</script>

<section class="panel grid gap-5" aria-labelledby="players-title">
  <h2 id="players-title">¿Cuántos sois?</h2>

  <div class="flex items-center gap-4">
    <button
      type="button"
      class="btn btn-quiet step"
      aria-label="Un jugador menos"
      disabled={players <= Math.max(1, named)}
      onclick={() => night.setPlayers(players - 1)}
    >
      −
    </button>
    <output class="min-w-16 text-center" aria-live="polite">
      <span class="block font-display text-5xl leading-none font-bold">{players}</span>
      <span class="hint">{players === 1 ? 'jugador' : 'jugadores'}</span>
    </output>
    <button
      type="button"
      class="btn btn-quiet step"
      aria-label="Un jugador más"
      disabled={players >= PLAYERS_MAX}
      onclick={() => night.setPlayers(players + 1)}
    >
      <Icon name="plus" size={18} />
    </button>
    <!-- One wooden piece per player; the pale ones have no name yet. -->
    <div class="flex min-w-0 flex-wrap" aria-hidden="true">
      {#each { length: Math.min(players, MEEPLES_MAX) }, seat (seat)}
        <span
          style:color={WHEEL_COLORS[seat % WHEEL_COLORS.length]?.face}
          class={seat < named ? '' : 'opacity-35'}
        >
          <Icon name="meeple" size={22} />
        </span>
      {/each}
    </div>
  </div>

  <fieldset class="grid gap-3">
    <legend class="mb-2 font-display text-lg font-semibold">¿Quién juega?</legend>
    {#if groups.length > 0}
      <div class="flex flex-wrap gap-2" role="group" aria-label="Grupos">
        {#each groups as group (group.id)}
          <Chip
            pressed={isGroupSelected(group.memberIds)}
            onclick={() => night.toggleGroup(group.memberIds)}
          >
            <Icon name="people" size={18} />
            <span class="truncate">{group.name}</span>
          </Chip>
        {/each}
      </div>
    {/if}
    <div class="flex flex-wrap gap-2" role="group" aria-label="Personas">
      <Chip
        pressed={setup.includesMe}
        onclick={() => night.change({ includesMe: !setup.includesMe })}
      >
        Yo
      </Chip>
      {#each circle?.people ?? [] as person (person.id)}
        <Chip
          pressed={setup.personIds.includes(person.id)}
          onclick={() => night.togglePerson(person.id)}
        >
          <span class="truncate">{person.name}</span>
        </Chip>
      {/each}
      {#each setup.guests as guest (guest.id)}
        <Chip pressed onclick={() => night.removeGuest(guest.id)}>
          <span class="truncate">{guest.name}</span>
          <Icon name="close" size={12} />
          <span class="sr-only">(invitado, pulsa para quitarlo)</span>
        </Chip>
      {/each}
      {#if !isAddingGuest && setup.guests.length < GUESTS_MAX}
        <button type="button" class="btn btn-quiet" onclick={() => (isAddingGuest = true)}>
          <Icon name="plus" size={14} />Invitado
        </button>
      {/if}
    </div>
    {#if isAddingGuest}
      <GuestForm
        defaultName="Invitado {setup.guests.length + 1}"
        onadd={(guest) => night.addGuest(guest)}
        onclose={() => (isAddingGuest = false)}
      />
    {/if}
  </fieldset>

  <fieldset>
    <legend class="mb-2 font-display text-lg font-semibold">¿Con qué juegos?</legend>
    <div class="flex flex-wrap gap-2">
      <Chip pressed={setup.usesMine} onclick={() => night.change({ usesMine: !setup.usesMine })}>
        Los míos
      </Chip>
      {#each groups as group (group.id)}
        <Chip
          pressed={!setup.skippedGroupIds.includes(group.id)}
          onclick={() => night.toggleShelf(group.id)}
        >
          <Icon name="shelf" size={18} />
          <span class="truncate">Estantería de {group.name}</span>
        </Chip>
      {/each}
      <Chip
        pressed={setup.usesTheirs}
        onclick={() => night.change({ usesTheirs: !setup.usesTheirs })}
      >
        Los de quienes juegan
      </Chip>
    </div>
  </fieldset>

  {#if night.hiddenPrivate > 0}
    <p class="hint">
      {night.hiddenPrivate === 1
        ? 'Un juego tuyo marcado «Solo yo» no aparece'
        : `${night.hiddenPrivate} juegos tuyos marcados «Solo yo» no aparecen`} porque jugáis varios.
    </p>
  {/if}
  {#if night.loadingPools}
    <p class="hint" role="status">Trayendo los juegos de tu gente…</p>
  {:else if night.withoutPool.length > 0}
    <p class="hint" role="status">
      Faltan los juegos de {night.withoutPool.map(({ name }) => name).join(', ')}: este dispositivo
      todavía no los ha descargado. Entrarán cuando haya conexión.
    </p>
  {/if}
</section>

<style>
  .step {
    flex: none;
    width: 3.25rem;
    height: 3.25rem;
    padding: 0;
    font-size: 1.5rem;
  }
</style>
