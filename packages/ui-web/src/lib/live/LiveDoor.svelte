<script lang="ts">
  import type { Group } from '@gamebox/core';
  import { Action } from '../action.svelte.ts';
  import { loadGroups } from '../people.ts';
  import Modal from '../components/Modal.svelte';
  import { session } from '../session.svelte.ts';
  import { roomHash } from '../toolbox-view.ts';
  import { createLiveTable, type LiveGame } from './api.ts';
  import JoinForm from './JoinForm.svelte';

  const { game, onclose }: { game: LiveGame; onclose: () => void } = $props();

  let groups = $state.raw<readonly Group[]>([]);
  let groupId = $state<string | null>(null);
  const action = new Action();

  $effect(() => {
    if (!session.profile) return;
    loadGroups().then((rows) => (groups = rows), (error: unknown) => console.warn('Groups not available', error));
  });

  const create = () =>
    void action.run(async () => {
      location.hash = roomHash(game, await createLiveTable(game, groupId));
    });
</script>

<!-- Creating or joining a room changes the address. -->
<svelte:window onhashchange={onclose} />

<Modal title="Jugar con varios móviles" {onclose}>
  {#if session.profile}
    <div class="grid gap-3">
      <p>Crea una sala y pasa el código. Cada persona ve y cambia lo mismo desde su móvil.</p>
      {#if groups.length > 0}
        <label class="field">
          ¿Quién puede entrar?
          <select class="input" bind:value={groupId}>
            <option value={null}>Cualquiera con el código</option>
            {#each groups as group (group.id)}<option value={group.id}>Solo gente de {group.name}</option>{/each}
          </select>
        </label>
      {/if}
      {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}
      <button type="button" class="btn justify-self-start" disabled={action.busy} onclick={create}>Crear la sala</button>
    </div>
    <h3 class="mt-8 mb-3">¿Ya hay una sala?</h3>
  {/if}
  <JoinForm />
</Modal>
