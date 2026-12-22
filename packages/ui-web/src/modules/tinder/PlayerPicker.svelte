<script lang="ts">
  import Chip from '../../lib/components/Chip.svelte';
  import GuestForm from '../../lib/components/GuestForm.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import type { Circle } from '../../lib/people.ts';
  import { GUESTS_MAX, type TinderSetup } from './setup.svelte.ts';

  const {
    setup,
    circle,
    isLocal,
  }: { setup: TinderSetup; circle: Circle | null; isLocal: boolean } = $props();

  let isAdding = $state(false);
  const { choices } = $derived(setup);
</script>

<fieldset class="panel grid gap-3">
  <legend class="sr-only">Jugadores</legend>
  <div>
    <h2>{isLocal ? '¿Quién vota?' : 'Gente sin cuenta'}</h2>
    <p class="hint">
      {isLocal
        ? 'El móvil irá pasando en este orden.'
        : 'Cuentan como jugadores, pero solo vota quien entra con su cuenta.'}
    </p>
  </div>
  <div class="flex flex-wrap gap-2">
    {#if isLocal}
      <Chip
        pressed={choices.includesMe}
        onclick={() => setup.change({ includesMe: !choices.includesMe })}
      >
        Yo
      </Chip>
      {#each circle?.people ?? [] as person (person.id)}
        <Chip
          pressed={choices.personIds.includes(person.id)}
          onclick={() => setup.togglePerson(person.id)}
        >
          <span class="truncate">{person.name}</span>
        </Chip>
      {/each}
    {/if}
    {#each choices.guests as guest (guest.id)}
      <Chip pressed onclick={() => setup.removeGuest(guest.id)}>
        <span class="truncate">{guest.name}</span>
        <Icon name="close" size={12} />
        <span class="sr-only">(invitado, pulsa para quitarlo)</span>
      </Chip>
    {/each}
    {#if !isAdding && choices.guests.length < GUESTS_MAX}
      <button type="button" class="btn btn-quiet" onclick={() => (isAdding = true)}>
        <Icon name="plus" size={14} />Invitado
      </button>
    {/if}
  </div>
  {#if isAdding}
    <GuestForm
      defaultName="Invitado {choices.guests.length + 1}"
      onadd={(guest) => setup.addGuest(guest)}
      onclose={() => (isAdding = false)}
    />
  {/if}
</fieldset>
