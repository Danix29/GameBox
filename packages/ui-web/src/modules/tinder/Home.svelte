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
    <div class="grid gap-3 sm:grid-cols-3">
      <a class="mode [--face:var(--purple)]" href={viewHash({ name: 'new', mode: 'live' })}>
        <Icon name="people" size={32} />
        <span>En vivo</span>
        <small>Cada persona con su móvil, a la vez</small>
      </a>
      <a class="mode [--face:var(--green)]" href={viewHash({ name: 'new', mode: 'async' })}>
        <Icon name="hourglass" size={32} />
        <span>Quedada</span>
        <small>Cada persona cuando pueda, en varios días</small>
      </a>
      <a class="mode [--face:var(--blue)]" href={viewHash({ name: 'new', mode: 'local' })}>
        <Glyph name="phone" size={32} />
        <span>Un solo móvil</span>
        <small>Pasándolo de mano en mano, también sin conexión</small>
      </a>
    </div>
  </section>

  <form class="panel grid gap-3" onsubmit={join}>
    <label class="field">
      ¿Te han pasado un código?
      <input class="input" bind:value={typed} maxlength="20" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="10 letras y números" required />
    </label>
    <p class="hint">En la sala verán tu nombre y, al terminar, tus votos.</p>
    {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}
    <button class="btn justify-self-start" disabled={action.busy}>Entrar en la sala</button>
  </form>

  <section class="grid gap-3" aria-labelledby="rooms-title">
    <h2 id="rooms-title">Tus salas</h2>
    {#if error}
      <p class="hint" role="status">{error}</p>
    {:else if rooms === null}
      <p class="text-muted" role="status">Buscando tus salas…</p>
    {:else if rooms.length === 0}
      <p class="text-muted">Todavía no has jugado ninguna.</p>
    {:else}
      <ul class="grid gap-2">
        {#each rooms as room (room.id)}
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
    {/if}
  </section>
</div>

<style>
  .mode,
  .resume {
    border-radius: 1.25rem;
    font-family: var(--font-display);
    font-weight: 600;
    transition: transform 120ms ease-out;
  }

  .mode {
    display: grid;
    gap: 0.25rem;
    align-content: start;
    padding: 1.125rem;
    background: var(--face);
    color: #ffffff;
    font-size: 1.375rem;
    box-shadow: 0 5px 0 color-mix(in srgb, var(--face), #000 35%);
  }

  .mode small {
    font-family: var(--font-sans);
    font-size: 0.9375rem;
    font-weight: 400;
  }

  .resume {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.875rem 1.125rem;
    background: var(--yellow);
    color: #1b1f4b;
    font-size: 1.125rem;
    box-shadow: 0 5px 0 color-mix(in srgb, var(--yellow), #000 35%);
  }

  .mode:active,
  .resume:active {
    transform: translateY(4px);
  }

  .room {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.75rem 1rem;
    border: 2px solid var(--line);
    border-radius: 1rem;
    background: var(--surface);
  }

  .status {
    flex: none;
    padding: 0.125rem 0.625rem;
    border: 2px solid var(--line);
    border-radius: 999px;
    font-size: 0.8125rem;
    font-weight: 600;
  }
</style>
