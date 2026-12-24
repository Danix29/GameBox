<script lang="ts">
  import Fold from '../../lib/components/Fold.svelte';
  import { normalizeTitle, type Connection } from '@gamebox/core';
  import type { Snippet } from 'svelte';
  import { Action } from '../../lib/action.svelte.ts';
  import * as api from '../../lib/api.ts';
  import ConfirmDialog from '../../lib/components/ConfirmDialog.svelte';
  import CopyCode from '../../lib/components/CopyCode.svelte';
  import { session } from '../../lib/session.svelte.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import LoadFailed from '../../lib/components/LoadFailed.svelte';
  import Modal from '../../lib/components/Modal.svelte';
  import { share } from '../../lib/share.ts';
  import { keepAwake } from '../../lib/wake-lock.ts';
  import { friendInvite, invitedBy } from './invite.ts';

  let connections = $state.raw<Connection[] | null>(null);
  let username = $state(invitedBy(location.hash));
  let search = $state('');
  let isShowingCode = $state(false);
  $effect(() => (isShowingCode ? keepAwake() : undefined));
  const link = $derived(friendInvite(session.profile?.username ?? ''));
  let notice = $state('');
  let blocking = $state.raw<Connection | null>(null);
  let removing = $state.raw<Connection | null>(null);
  const SEARCH_FROM = 8;
  const loading = new Action();
  const action = new Action();

  const pending = $derived(connections?.filter((c) => c.status === 'pending') ?? []);
  const incoming = $derived(pending.filter((c) => c.is_incoming));
  const outgoing = $derived(pending.filter((c) => !c.is_incoming));
  const friends = $derived(connections?.filter((c) => c.status === 'accepted') ?? []);
  const found = $derived.by(() => {
    const wanted = normalizeTitle(search);
    return wanted === '' ? friends : friends.filter((c) => normalizeTitle(`${c.display_name} ${c.username}`).includes(wanted));
  });
  const blocked = $derived(connections?.filter((c) => c.status === 'blocked') ?? []);

  const reload = async () => {
    connections = await api.listConnections();
  };
  const load = () => loading.run(reload);
  void load();

  const act = (task: () => Promise<unknown>) => {
    notice = '';
    return action.run(async () => {
      await task();
      await reload();
    });
  };

  function add(event: SubmitEvent) {
    event.preventDefault();
    void act(async () => {
      const status = await api.requestFriendship(username);
      notice = status === 'accepted' ? 'Ya sois amigos.' : 'Solicitud enviada. La verá al abrir GameBox.';
      username = '';
    });
  }
</script>

{#snippet people(list: Connection[], buttons: Snippet<[Connection]>)}
  <ul>
    {#each list as connection (connection.friendship_id)}
      <li class="row">
        <div class="min-w-0">
          <p class="truncate font-semibold">{connection.display_name}</p>
          <p class="hint truncate">@{connection.username}</p>
        </div>
        {@render buttons(connection)}
      </li>
    {/each}
  </ul>
{/snippet}

{#snippet removeButton(connection: Connection, label: string)}
  <button
    class="btn btn-quiet"
    disabled={action.busy}
    onclick={() => act(() => api.removeFriendship(connection.friendship_id))}
  >
    {label}
  </button>
{/snippet}

{#snippet blockButton(connection: Connection)}
  <button class="btn btn-quiet" onclick={() => (blocking = connection)}>Bloquear</button>
{/snippet}

{#snippet incomingButtons(connection: Connection)}
  <button
    class="btn"
    disabled={action.busy}
    onclick={() =>
      act(async () => {
        await api.acceptFriendship(connection.friendship_id);
        toasts.show(`Ya sois amigos ${connection.display_name} y tú.`);
      })}
  >
    Aceptar
  </button>
  {@render removeButton(connection, 'Rechazar')}
  {@render blockButton(connection)}
{/snippet}

{#snippet friendButtons(connection: Connection)}
  <button class="btn btn-quiet" onclick={() => (removing = connection)}>Eliminar</button>
  {@render blockButton(connection)}
{/snippet}

{#snippet outgoingButtons(connection: Connection)}
  {@render removeButton(connection, 'Cancelar')}
{/snippet}

{#snippet blockedButtons(connection: Connection)}
  {@render removeButton(connection, 'Desbloquear')}
{/snippet}

<section class="panel grid gap-5" aria-labelledby="friends-title">
  <h2 id="friends-title">Amigos{friends.length > 0 ? ` (${friends.length})` : ''}</h2>

  {#if session.profile}
    <div class="grid gap-1">
      <p class="hint">Tu usuario, para que te añadan</p>
      <CopyCode code={session.profile.username} label="Copiar" />
      <div class="mt-2 flex flex-wrap gap-2">
        <button type="button" class="btn btn-quiet" aria-haspopup="dialog" onclick={() => (isShowingCode = true)}>Enseñar mi QR</button>
        <button type="button" class="btn btn-quiet" onclick={() => void share({ title: 'GameBox', text: `Añádeme en GameBox. Soy @${session.profile?.username}.`, url: link })}>
          Enviar mi enlace
        </button>
      </div>
    </div>
  {/if}

  <form class="grid gap-2" onsubmit={add}>
    <label class="field" for="friend-username">Añadir por usuario</label>
    <div class="flex gap-2">
      <input
        id="friend-username"
        class="input"
        bind:value={username}
        autocapitalize="none"
        autocomplete="off"
        spellcheck="false"
        required
      />
      <button class="btn" disabled={action.busy}>{action.busy ? 'Buscando…' : 'Añadir'}</button>
    </div>
    <p role="status" class="hint">{notice}</p>
    {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}
  </form>

  {#if connections === null}
    {#if loading.error}
      <p class="text-danger" role="alert">{loading.error}</p>
      <button class="btn btn-quiet justify-self-start" onclick={load}>Volver a intentarlo</button>
    {:else}
      <p class="text-muted" role="status">Cargando…</p>
    {/if}
  {:else}
    {#if incoming.length > 0}
      <div>
        <h3>Quieren ser tus amigos</h3>
        {@render people(incoming, incomingButtons)}
      </div>
    {/if}
    {#if friends.length > 0}
      {#if friends.length > SEARCH_FROM}
        <input class="input" type="search" placeholder="Buscar entre tus amigos" aria-label="Buscar entre tus amigos" autocomplete="off" bind:value={search} />
      {/if}
      {@render people(found, friendButtons)}
      {#if found.length === 0}<p class="text-muted" role="status">Nadie se llama así.</p>{/if}
    {:else if incoming.length === 0}
      <p class="text-muted">
        Todavía no tienes amigos aquí. Pídeles su usuario y añádelos.
      </p>
    {/if}
    {#if outgoing.length > 0}
      <div>
        <h3>Solicitudes enviadas</h3>
        {@render people(outgoing, outgoingButtons)}
      </div>
    {/if}
    {#if blocked.length > 0}
      <Fold label="Personas bloqueadas ({blocked.length})" summaryClass="cursor-pointer font-semibold">
        {@render people(blocked, blockedButtons)}
      </Fold>
    {/if}
  {/if}
</section>

{#each removing ? [removing] : [] as target (target.id)}
  <ConfirmDialog
    title="Eliminar a {target.display_name} de tus amigos"
    body="Dejaréis de ver vuestras bibliotecas. Para volver a ser amigos hará falta otra solicitud."
    confirmLabel="Eliminar"
    onconfirm={async () => {
      await api.removeFriendship(target.friendship_id);
      await reload();
    }}
    onclose={() => (removing = null)}
  />
{/each}

{#each blocking ? [blocking] : [] as target (target.id)}
  <ConfirmDialog
    title="Bloquear a {target.display_name}"
    body="Dejaréis de ser amigos y no podrá encontrarte ni enviarte solicitudes. No recibirá ningún aviso."
    confirmLabel="Bloquear"
    onconfirm={async () => {
      await api.blockProfile(target.id);
      await reload();
    }}
    onclose={() => (blocking = null)}
  />
{/each}

<style>
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    padding-block: calc(var(--gap) * 0.75);
  }

  .row + .row {
    border-top: 1px solid var(--line);
  }

  .row > :first-child {
    flex: 1 1 8rem;
  }
</style>

{#if isShowingCode}
  {#await import('../../lib/components/QrCode.svelte') then { default: QrCode }}
    <Modal title="Añádeme en GameBox" onclose={() => (isShowingCode = false)}>
      <div class="grid gap-4 text-center">
        <QrCode text={link} label="Código QR para añadirte como amigo" />
        <p>Que lo escaneen con la cámara. Tu usuario les saldrá ya escrito.</p>
        <p class="text-lg font-semibold">@{session.profile?.username}</p>
      </div>
    </Modal>
  {:catch}
    <LoadFailed onclose={() => (isShowingCode = false)} />
  {/await}
{/if}
