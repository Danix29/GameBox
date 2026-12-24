<script lang="ts">
  import { untrack } from 'svelte';
  import { Action } from '../../lib/action.svelte.ts';
  import ConfirmDialog from '../../lib/components/ConfirmDialog.svelte';
  import { TIEBREAK_MAX } from '../../lib/tiebreak.ts';
  import Lobby from './Lobby.svelte';
  import MatchScreen from './MatchScreen.svelte';
  import People from './People.svelte';
  import ProposalForm from './ProposalForm.svelte';
  import Proposals from './Proposals.svelte';
  import { OnlineRoom } from './room.svelte.ts';
  import Setup from './Setup.svelte';
  import SoundButton from '../../lib/components/SoundButton.svelte';
  import SwipeDeck from './SwipeDeck.svelte';
  import Tiebreak from './Tiebreak.svelte';
  import { share } from '../../lib/share.ts';
  import { keepAwake } from '../../lib/wake-lock.ts';
  import { inviteLink, openView, viewHash } from './view.ts';

  const { id, myId }: { id: string; myId: string } = $props();

  const room = new OnlineRoom(untrack(() => id));
  const action = new Action();
  let isProposing = $state(false);
  let isEditing = $state(false);
  let isLeaving = $state(false);
  let isClosing = $state(false);
  let removing = $state.raw<{ id: string; name: string } | null>(null);

  const view = $derived(room.view);
  const canPropose = $derived(room.status === 'swiping' || room.status === 'tiebreak');
  const current = $derived(room.remaining[0]?.game.id);

  const closesAt = $derived(
    view?.room.expires_at &&
      new Date(view.room.expires_at).toLocaleString('es', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }),
  );

  $effect(() => room.open());
  $effect(() => (room.status === 'swiping' && view?.room.mode === 'live' ? keepAwake() : undefined));
  const invite = (code: string) =>
    void share({ title: 'GameBox', text: '¿A qué jugamos? Entra y vota.', url: inviteLink(code) });

  const home = () => openView({ name: 'home', code: '' });
</script>

{#if room.isGone}
  <h1>Tinder</h1>
  <div class="panel mt-6 grid max-w-xl justify-items-start gap-4" role="alert">
    <p>Esta sala ya no existe o ya no participas en ella.</p>
    <a class="btn" href={viewHash({ name: 'home', code: '' })}>Ver mis salas</a>
  </div>
{:else if !view}
  {#if room.error}
    <div class="panel grid max-w-xl justify-items-start gap-4" role="alert">
      <p>{room.error}</p>
      <button type="button" class="btn" onclick={() => void room.refresh()}>Volver a intentarlo</button>
    </div>
  {:else}
    <p class="text-muted" role="status">Abriendo la sala…</p>
  {/if}
{:else if isEditing}
  <Setup
    {myId}
    mode={view.room.mode === 'async' ? 'async' : 'live'}
    room={view}
    onsaved={() => {
      isEditing = false;
      void room.refresh();
    }}
  />
{:else}
  <header class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <!-- On a phone the cards need the room more than the title does. -->
    <div class={['min-w-0', { 'sr-only sm:not-sr-only': room.status === 'swiping' }]}>
      <h1 class="text-2xl">{view.room.mode === 'async' ? 'Quedada' : 'Sala en vivo'}</h1>
    </div>
    <div class="flex flex-wrap gap-2">
      {#if canPropose}
        <button type="button" class="btn btn-quiet" onclick={() => (isProposing = true)}>
          Proponer cambio de filtro
        </button>
      {/if}
      <SoundButton />
    </div>
  </header>

  {#if room.error}
    <p class="mb-3 text-danger" role="alert">
      {#if room.pendingVotes > 0}
        Sin conexión. {room.pendingVotes === 1
          ? 'Tu último voto se enviará'
          : `Tus ${room.pendingVotes} votos se enviarán`} cuando vuelva.
      {:else}
        {room.error}
      {/if}
    </p>
  {/if}
  {#if room.notice}<p class="notice mb-3" role="status">{room.notice}</p>{/if}

  <div class={['layout', { 'is-single': room.status === 'finished' }]}>
    <div class="grid content-start gap-4">
      {#if canPropose}<Proposals {room} />{/if}

      {#if room.status === 'configuring'}
        <Lobby {room} onedit={() => (isEditing = true)} />
      {:else if room.status === 'cancelled'}
        <div class="panel grid justify-items-start gap-4">
          <h2>La sala se ha cancelado</h2>
          <a class="btn" href={viewHash({ name: 'home', code: '' })}>Ver mis salas</a>
        </div>
      {:else if room.result}
        <MatchScreen
          game={room.result.game}
          isMatch={room.result.isMatch}
          detail="{room.result.wanted} de {room.voters} lo querían"
          players={view.participants.map(({ id: seat, profile_id, name }) => ({
            id: profile_id ?? seat,
            name,
            isGuest: profile_id === null,
          }))}
        />
      {:else if room.isPreparing}
        <p class="text-muted" role="status">Barajando las cartas…</p>
      {:else if room.status === 'tiebreak'}
        <Tiebreak
          ranked={room.rank(TIEBREAK_MAX)}
          waitingFor={view.is_host ? '' : room.hostName}
          computeRelaxed={() => room.computeRelaxed()}
          onrelax={({ patch }) => room.relax(patch)}
          onchoose={(game) => room.choose(game.id)}
        />
      {:else if current}
        <div class="flex items-center justify-between gap-3 font-semibold">
          <p aria-live="polite">{room.votedCount(current)}/{room.voters} han votado este</p>
          <p class="hint">{room.remaining.length === 1 ? 'Última carta' : `Quedan ${room.remaining.length}`}</p>
        </div>
        <SwipeDeck
          cards={room.remaining}
          vetoesLeft={room.vetoesLeft}
          canUndo={room.canReopen}
          onvote={(gameId, vote) => room.vote(gameId, vote)}
          onundo={() => room.reopen()}
        />
      {:else}
        <div class="panel grid justify-items-start gap-3" role="status">
          <h2>Ya has votado todo</h2>
          <p class="text-muted">
            {view.room.mode === 'async'
              ? 'Puedes cerrar la app. Entra más tarde para ver si hay match.'
              : 'Falta que termine el resto.'}
          </p>
          <button type="button" class="btn btn-quiet" disabled={!room.canReopen} onclick={() => room.reopen()}>
            Cambiar el último voto
          </button>
        </div>
      {/if}
    </div>

    {#if room.status !== 'finished' && room.status !== 'cancelled'}
      <aside class="panel grid content-start gap-4" aria-labelledby="people-title">
        <h2 id="people-title">
          {view.participants.length === 1 ? '1 participante' : `${view.participants.length} participantes`}
        </h2>
        <People {room} onremove={(personId, name) => (removing = { id: personId, name })} />
        {#if closesAt && view.room.mode === 'async' && room.status !== 'tiebreak'}
          <p class="hint">Se vota hasta el {closesAt}.</p>
        {/if}
        {#if room.status === 'swiping'}
          <p class="hint">Código para entrar: <span class="font-semibold select-all">{view.room.code}</span></p>
        {/if}
        <div class="flex flex-wrap gap-2">
          {#if room.status === 'swiping'}
            <button type="button" class="btn btn-quiet" onclick={() => invite(view.room.code)}>Invitar</button>
          {/if}
          {#if view.is_host && room.status === 'swiping' && !room.isPreparing}
            <button
              type="button"
              class="btn btn-quiet"
              disabled={action.busy}
              onclick={() => (isClosing = true)}
            >
              Terminar ya de votar
            </button>
          {/if}
          <button type="button" class="btn btn-quiet" onclick={() => (isLeaving = true)}>
            {view.is_host ? 'Cancelar la sala' : 'Salir de la sala'}
          </button>
        </div>
        {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}
      </aside>
    {/if}
  </div>

  {#if isProposing && room.filters}
    <ProposalForm {room} filters={room.filters} onclose={() => (isProposing = false)} />
  {/if}
  {#if isClosing}
    <ConfirmDialog
      title="Terminar ya de votar"
      body="Nadie podrá votar más cartas y se decidirá con los votos que hay."
      confirmLabel="Terminar"
      onconfirm={room.closeVoting}
      onclose={() => (isClosing = false)}
    />
  {/if}
  {#if isLeaving}
    <ConfirmDialog
      title={view.is_host ? 'Cancelar la sala' : 'Salir de la sala'}
      body={view.is_host
        ? 'Nadie podrá seguir votando y no se podrá recuperar.'
        : 'Se borrarán tus votos. Para volver necesitarás el código.'}
      confirmLabel={view.is_host ? 'Cancelar la sala' : 'Salir'}
      onconfirm={async () => {
        await room.leave();
        home();
      }}
      onclose={() => (isLeaving = false)}
    />
  {/if}
  {#if removing}
    <ConfirmDialog
      title="Sacar a {removing.name}"
      body="Se borrarán sus votos y el código de la sala cambiará."
      confirmLabel="Sacar"
      onconfirm={() => room.remove(removing?.id ?? '')}
      onclose={() => (removing = null)}
    />
  {/if}
{/if}

<style>
  .layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1.5rem;
    align-items: start;
  }

  .notice {
    padding: 0.5rem 0.875rem;
    border: 1px solid var(--accent-text);
    border-radius: var(--radius);
  }

  @media (min-width: 1024px) {
    .layout:not(.is-single) {
      grid-template-columns: minmax(0, 30rem) minmax(0, 20rem);
      justify-content: center;
    }
  }
</style>
