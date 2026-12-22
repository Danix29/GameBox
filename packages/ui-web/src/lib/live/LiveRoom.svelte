<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Action } from '../action.svelte.ts';
  import ConfirmDialog from '../components/ConfirmDialog.svelte';
  import CopyCode from '../components/CopyCode.svelte';
  import { session } from '../session.svelte.ts';
  import { roomHash, tableInvite } from '../toolbox-view.ts';
  import { removeMember, type LiveGame } from './api.ts';
  import { LiveTable } from './table.svelte.ts';

  const {
    roomId,
    game,
    exitHash,
    children,
  }: { roomId: string; game: LiveGame; exitHash: string; children: Snippet<[LiveTable]> } = $props();

  // svelte-ignore state_referenced_locally
  const table = new LiveTable(roomId);
  const action = new Action();
  let isLeaving = $state(false);
  let isOpen = $state(false);

  $effect(() => {
    if (session.profile) return table.open();
  });
  // The address may have been written by hand, or be of another tool.
  $effect(() => {
    const actual = table.view?.room.game;
    if (actual && actual !== game) location.replace(roomHash(actual, roomId));
  });

  const view = $derived(table.view);
  const here = $derived(view?.members.filter(({ id }) => table.present.includes(id)).length ?? 0);

  async function share() {
    if (!table.view) return;
    try {
      await navigator.share({ title: 'GameBox', url: tableInvite(table.view.room.code) });
    } catch {
      // Closed without choosing anyone.
    }
  }
</script>

{#if session.status === 'signed-out'}
  <div class="panel grid max-w-xl justify-items-start gap-4">
    <p>Entra con tu cuenta para volver a la sala.</p>
    <a class="btn" href="#/perfil">Entrar o crear cuenta</a>
  </div>
{:else if table.isGone}
  <div class="panel grid max-w-xl justify-items-start gap-4" role="status">
    <h2>La sala está cerrada</h2>
    <p>La cerró quien la creó, o ya no participas en ella.</p>
    <a class="btn" href={exitHash}>Seguir con un solo móvil</a>
  </div>
{:else if !view}
  {#if table.error}
    <div class="panel grid max-w-xl justify-items-start gap-4" role="alert">
      <p>{table.error}</p>
      <button type="button" class="btn" onclick={() => void table.refresh()}>Volver a intentarlo</button>
    </div>
  {:else}
    <p class="text-muted" role="status">Abriendo la sala…</p>
  {/if}
{:else}
  <details class="panel room" bind:open={isOpen}>
    <summary>
      <span class={['light', { 'is-on': table.isConnected }]} aria-hidden="true"></span>
      <span class="min-w-0 flex-1 font-semibold" role="status">
        {#if table.isConnected}
          {here === 1 ? 'Solo estás tú' : `${here} personas conectadas`}
        {:else}
          Sin conexión con la sala. Se está intentando otra vez…
        {/if}
      </span>
      <strong class="font-display tracking-wider">{view.room.code}</strong>
    </summary>
    <div class="mt-4 grid gap-4">
      <div class="flex flex-wrap items-center gap-3">
        <CopyCode code={view.room.code} label="Copiar código" />
        {#if 'share' in navigator}
          <button type="button" class="btn btn-quiet" onclick={share}>Enviar enlace</button>
        {/if}
      </div>
      <ul class="grid gap-2 sm:grid-cols-2">
        {#each view.members as member (member.id)}
          <li class="flex items-center gap-2">
            <span class={['light', { 'is-on': table.present.includes(member.id) }]} aria-hidden="true"></span>
            <span class="min-w-0 flex-1 break-words">
              {member.name}{member.id === view.my_member_id ? ' (tú)' : ''}{member.is_host ? ', creó la sala' : ''}
              <span class="sr-only">{table.present.includes(member.id) ? 'en la sala' : 'fuera'}</span>
            </span>
            {#if view.is_host && member.id !== view.my_member_id}
              <button
                type="button"
                class="btn btn-quiet min-h-0 px-3 py-1 text-sm"
                disabled={action.busy}
                aria-label="Quitar a {member.name}"
                onclick={() => void action.run(async () => void (await removeMember(member.id), await table.refresh()))}
              >
                Quitar
              </button>
            {/if}
          </li>
        {/each}
      </ul>
      {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}
      <button type="button" class="btn btn-quiet justify-self-start" onclick={() => (isLeaving = true)}>
        {view.is_host ? 'Cerrar la sala' : 'Salir de la sala'}
      </button>
    </div>
  </details>

  {#if view.members.length === 1 && !isOpen}
    <p class="hint mb-4">Pasa el código {view.room.code} para que entre más gente.</p>
  {/if}
  {@render children(table)}

  {#if isLeaving}
    <ConfirmDialog
      title={view.is_host ? '¿Cerrar la sala?' : '¿Salir de la sala?'}
      body={view.is_host
        ? 'Se cierra para todo el mundo y lo que hay en la mesa se pierde.'
        : 'Podrás volver a entrar con el código mientras siga abierta.'}
      confirmLabel={view.is_host ? 'Cerrar la sala' : 'Salir'}
      onconfirm={async () => {
        await table.leave();
        location.hash = exitHash;
      }}
      onclose={() => (isLeaving = false)}
    />
  {/if}
{/if}

<style>
  .room {
    margin-bottom: 1rem;
    padding-block: 0.625rem;
  }

  summary {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    min-height: 2rem;
    cursor: pointer;
    list-style: none;
  }

  .light {
    flex: none;
    width: 0.75rem;
    height: 0.75rem;
    border: 2px solid var(--muted);
    border-radius: 50%;
  }

  .light.is-on {
    border-color: var(--green);
    background: var(--green);
  }
</style>
