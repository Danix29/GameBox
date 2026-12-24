<script lang="ts">
  import type { TinderRoomSummary, TinderStatus } from '@gamebox/core';
  import { untrack } from 'svelte';
  import { Action } from '../../lib/action.svelte.ts';
  import Icon from '../../lib/components/Icon.svelte';
  import { toUserMessage } from '../../lib/errors.ts';
  import { joinRoom, listRooms } from './api.ts';
  import Glyph from '../../lib/components/Glyph.svelte';
  import { readSavedGame } from './local-game.ts';
  import { openView, viewHash } from './view.ts';

  const STATUS: Record<TinderStatus, string> = {
    configuring: 'Sin empezar',
    swiping: 'Votando',
    tiebreak: 'Por desempatar',
    finished: 'Terminada',
    cancelled: 'Cancelada',
  };

  const { code }: { code: string } = $props();

  let typed = $state(untrack(() => code));
  $effect(() => {
    if (code) typed = code;
  });
  const action = new Action();
  const isOver = ({ status }: TinderRoomSummary) => status === 'finished' || status === 'cancelled';
  let rooms = $state.raw<TinderRoomSummary[] | null>(null);
  let error = $state('');
  let hasLocalGame = $state(false);

  async function load() {
    error = '';
    try {
      rooms = await listRooms();
    } catch (reason) {
      console.warn(reason);
      error = toUserMessage(reason);
    }
  }
  void load();
  void readSavedGame().then((saved) => {
    hasLocalGame = saved !== undefined && saved.state.phase !== 'finished';
  });

  function join(event: SubmitEvent) {
    event.preventDefault();
    void action.run(async () => openView({ name: 'room', id: await joinRoom(typed) }));
  }

  function describe({ status, players, deck_size, my_votes, matched_title }: TinderRoomSummary): string {
    if (status === 'finished' && matched_title) return `Salió ${matched_title}`;
    const people = players === 1 ? '1 persona' : `${players} personas`;
    return status === 'swiping' && deck_size > 0
      ? `${people}, llevas ${Math.min(my_votes, deck_size)} de ${deck_size} cartas`
      : people;
  }
</script>

<svelte:window ononline={() => void load()} />

{#snippet list(shown: readonly TinderRoomSummary[])}
  <ul class="grid gap-2">
    {#each shown as room (room.id)}
      <li>
        <a class="room" href={viewHash({ name: 'room', id: room.id })}>
          <span class="min-w-0">
            <span class="block truncate font-semibold">
              {room.is_host ? 'Tu' : 'La'} {room.mode === 'async' ? 'quedada' : 'sala'}{room.is_host ? '' : ` de ${room.host_name}`}{room.group_name ? ` con ${room.group_name}` : ''}
            </span>
            <span class="hint block truncate">{describe(room)}</span>
          </span>
          <span class="status">{STATUS[room.status]}</span>
        </a>
      </li>
    {/each}
  </ul>
{/snippet}

<h1 class="mb-5">Tinder</h1>

<div class="grid max-w-4xl gap-6">
  {#if hasLocalGame}
    <a class="resume" href={viewHash({ name: 'local' })}>
      <Glyph name="phone" size={28} />
      <span>Seguir la partida de este móvil</span>
    </a>
  {/if}

  <section aria-labelledby="modes-title">
    <h2 id="modes-title" class="mb-3">¿Cómo votáis hoy?</h2>
    <div class="modes">
      <a class="mode" href={viewHash({ name: 'new', mode: 'live' })}>
        <Icon name="people" size={32} />
        <span>En vivo</span>
        <small>Cada persona con su móvil, a la vez</small>
      </a>
      <a class="mode" href={viewHash({ name: 'new', mode: 'async' })}>
        <Icon name="hourglass" size={32} />
        <span>Quedada</span>
        <small>Cada persona cuando pueda, en varios días</small>
      </a>
      <a class="mode" href={viewHash({ name: 'new', mode: 'local' })}>
        <Glyph name="phone" size={32} />
        <span>Un solo móvil</span>
        <small>Pasándolo de mano en mano, también sin conexión</small>
      </a>
    </div>
  </section>

  <form class="panel grid gap-3" onsubmit={join}>
    <label class="field">
      ¿Te han pasado un código?
      <input class="input" bind:value={typed} maxlength="24" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="10 letras y números" required />
    </label>
    <p class="hint">En la sala verán tu nombre y, al terminar, tus votos.</p>
    {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}
    <button class="btn justify-self-start" disabled={action.busy}>{action.busy ? 'Entrando…' : 'Entrar en la sala'}</button>
  </form>

  <section class="grid gap-3" aria-labelledby="rooms-title">
    <h2 id="rooms-title">Tus salas</h2>
    {#if error}
      <div class="grid justify-items-start gap-3" role="status">
        <p class="hint">{error}</p>
        <button type="button" class="btn btn-quiet" onclick={() => void load()}>Volver a intentarlo</button>
      </div>
    {:else if rooms === null}
      <p class="text-muted" role="status">Buscando tus salas…</p>
    {:else if rooms.length === 0}
      <p class="text-muted">Todavía no has jugado ninguna.</p>
    {:else}
      {const open = $derived(rooms.filter((room) => !isOver(room)))}
      {const over = $derived(rooms.filter(isOver))}
      {#if open.length > 0}{@render list(open)}{:else}<p class="text-muted">No tienes ninguna en marcha.</p>{/if}
      {#if over.length > 0}
        <details open={open.length === 0}>
          <summary class="w-fit cursor-pointer py-1 font-semibold">Terminadas ({over.length})</summary>
          <div class="mt-3">{@render list(over)}</div>
        </details>
      {/if}
    {/if}
  </section>
</div>

<style>
  .modes {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }

  .mode:first-child {
    grid-column: 1 / -1;
  }

  .mode,
  .resume {
    border-radius: var(--radius);
    font-weight: 600;
    transition: transform 220ms var(--ease-out);
  }

  .mode {
    display: grid;
    gap: 0.25rem;
    align-content: end;
    min-height: 8.5rem;
    padding: 1rem;
    background: var(--surface);
    font-size: 1.375rem;
    letter-spacing: -0.02em;
    line-height: 1.1;
  }

  .mode :global(svg) {
    margin-bottom: auto;
    color: var(--accent-text);
  }

  .mode small {
    color: var(--muted);
    font-size: 0.9375rem;
    font-weight: 400;
    letter-spacing: 0;
    line-height: 1.3;
  }

  /* The usual one, all together, takes the whole row. */
  .mode:first-child {
    background: var(--accent);
    color: var(--on-accent);
    font-size: 2rem;
  }

  .mode:first-child :is(small, :global(svg)) {
    color: inherit;
  }

  .resume {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.875rem 1.125rem;
    background: var(--accent);
    color: var(--on-accent);
    font-size: 1.125rem;
  }

  .mode:active,
  .resume:active {
    transform: scale(0.985);
  }

  .room {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.75rem 1rem;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--surface);
  }

  .status {
    flex: none;
    padding: 0.125rem 0.625rem;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    font-size: 0.8125rem;
    font-weight: 600;
  }
</style>
