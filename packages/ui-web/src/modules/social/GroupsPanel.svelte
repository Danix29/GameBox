<script lang="ts">
  import type { Group } from '@gamebox/core';
  import { GROUP_NAME_MAX, GROUP_NAME_MIN } from '@gamebox/core/constants';
  import { Action } from '../../lib/action.svelte.ts';
  import * as api from '../../lib/api.ts';
  import GroupCard from './GroupCard.svelte';

  let groups = $state.raw<Group[] | null>(null);
  let name = $state('');
  let code = $state('');
  let claimCode = $state('');
  let claimed = $state(false);
  // Remounts the cards after a claim, which changes members without changing the groups.
  let version = $state(0);
  const loading = new Action();
  const creating = new Action();
  const joining = new Action();
  const claiming = new Action();

  const reload = async () => {
    groups = await api.listGroups();
  };
  const load = () => loading.run(reload);
  void load();

  function create(event: SubmitEvent) {
    event.preventDefault();
    void creating.run(async () => {
      await api.createGroup(name);
      name = '';
      await reload();
    });
  }

  function join(event: SubmitEvent) {
    event.preventDefault();
    void joining.run(async () => {
      await api.joinGroup(code);
      code = '';
      await reload();
    });
  }

  async function claim(event: SubmitEvent) {
    event.preventDefault();
    claimed = false;
    claimed = await claiming.run(async () => {
      await api.claimGhost(claimCode);
      claimCode = '';
      await reload();
      version += 1;
    });
  }
</script>

<section class="grid gap-6" aria-labelledby="groups-title">
  <h2 id="groups-title" class="sr-only">Grupos</h2>

  <div class="panel grid gap-5 sm:grid-cols-2">
    <form class="grid content-start gap-2" onsubmit={create}>
      <label class="field" for="group-name">Crear un grupo</label>
      <input
        id="group-name"
        class="input"
        bind:value={name}
        minlength={GROUP_NAME_MIN}
        maxlength={GROUP_NAME_MAX}
        placeholder="Los martes de mesa"
        required
      />
      <button class="btn justify-self-start" disabled={creating.busy}>Crear grupo</button>
      {#if creating.error}<p class="text-danger" role="alert">{creating.error}</p>{/if}
    </form>
    <form class="grid content-start gap-2" onsubmit={join}>
      <label class="field" for="invite-code">Unirte con un código</label>
      <input
        id="invite-code"
        class="input"
        bind:value={code}
        autocomplete="off"
        autocapitalize="characters"
        spellcheck="false"
        required
      />
      <button class="btn justify-self-start" disabled={joining.busy}>Unirme</button>
      {#if joining.error}<p class="text-danger" role="alert">{joining.error}</p>{/if}
    </form>
    <details class="sm:col-span-2">
      <summary class="cursor-pointer font-semibold">
        Tengo un código para reclamar un perfil
      </summary>
      <form class="mt-3 grid gap-2" onsubmit={claim}>
        <label class="field" for="claim-code">Código del perfil fantasma</label>
        <input
          id="claim-code"
          class="input"
          bind:value={claimCode}
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          required
        />
        <button class="btn justify-self-start" disabled={claiming.busy}>Reclamar perfil</button>
        {#if claiming.error}<p class="text-danger" role="alert">{claiming.error}</p>{/if}
        {#if claimed}<p role="status">Perfil reclamado. Sus grupos ya son tuyos.</p>{/if}
      </form>
    </details>
  </div>

  {#if groups === null}
    {#if loading.error}
      <div class="panel grid justify-items-start gap-3">
        <p class="text-danger" role="alert">{loading.error}</p>
        <button class="btn btn-quiet" onclick={load}>Volver a intentarlo</button>
      </div>
    {:else}
      <p class="text-muted" role="status">Cargando…</p>
    {/if}
  {:else}
    {#each groups as group (`${group.id}:${version}`)}
      <GroupCard {group} onchange={reload} />
    {:else}
      <p class="text-muted">
        No estás en ningún grupo. Crea uno y comparte su código, o únete con el código de otra
        persona.
      </p>
    {/each}
  {/if}
</section>
