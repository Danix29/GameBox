<script lang="ts">
  import Chip from '../../lib/components/Chip.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import type { Circle } from '../../lib/people.ts';
  import type { TinderSetup } from './setup.svelte.ts';

  const { setup, circle }: { setup: TinderSetup; circle: Circle | null } = $props();

  // A ghost has no library of their own until someone claims the profile.
  const people = $derived((circle?.people ?? []).filter(({ isGhost }) => !isGhost));
  const { profileIds, groupIds } = $derived(setup.libraries);
</script>

<fieldset class="panel grid gap-3">
  <legend class="sr-only">Bibliotecas</legend>
  <div>
    <h2>¿Con qué juegos?</h2>
    <p class="hint">Elige cada vez de quién salen las cartas. Los juegos «Solo yo» no entran.</p>
  </div>
  <div class="flex flex-wrap gap-2">
    <Chip pressed={profileIds.includes(setup.myId)} onclick={() => setup.toggleProfile(setup.myId)}>
      Los míos
    </Chip>
    {#each circle?.groups ?? [] as group (group.id)}
      <Chip pressed={groupIds.includes(group.id)} onclick={() => setup.toggleShelf(group.id)}>
        <Icon name="shelf" size={18} />
        <span class="truncate">Estantería de {group.name}</span>
      </Chip>
    {/each}
    {#each people as person (person.id)}
      <Chip pressed={profileIds.includes(person.id)} onclick={() => setup.toggleProfile(person.id)}>
        <span class="truncate">Los de {person.name}</span>
      </Chip>
    {/each}
  </div>
  {#if !setup.hasGames}<p class="hint" role="status">Elige al menos una, o incluye abajo los juegos de fiesta de la app.</p>{/if}
</fieldset>
