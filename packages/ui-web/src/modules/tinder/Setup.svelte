<script lang="ts">
  import type { TinderRoomView } from '@gamebox/core';
  import Fold from '../../lib/components/Fold.svelte';
  import { untrack } from 'svelte';
  import { Action } from '../../lib/action.svelte.ts';
  import AdvancedFilters from '../../lib/components/AdvancedFilters.svelte';
  import MoodFilters from '../../lib/components/MoodFilters.svelte';
  import Switch from '../../lib/components/Switch.svelte';
  import { toUserMessage } from '../../lib/errors.ts';
  import { loadCircle, type Circle } from '../../lib/people.ts';
  import { loadMeta } from '../../lib/pools.ts';
  import { createRoom, updateRoom } from './api.ts';
  import LibraryPicker from './LibraryPicker.svelte';
  import { startLocalGame } from './local-game.ts';
  import PlayerPicker from './PlayerPicker.svelte';
  import RulePicker from './RulePicker.svelte';
  import { TinderSetup } from './setup.svelte.ts';
  import { openView, viewHash, type NewRoomMode } from './view.ts';

  const TITLES: Record<NewRoomMode, string> = {
    live: 'Sala en vivo',
    async: 'Quedada',
    local: 'Un solo móvil',
  };

  const {
    myId,
    mode,
    room = null,
    onsaved,
  }: {
    myId: string;
    mode: NewRoomMode;
    /** A room in the lobby whose settings are being changed. */
    room?: TinderRoomView | null;
    onsaved?: () => void;
  } = $props();

  const setup = new TinderSetup(untrack(() => myId), untrack(() => mode === 'local'));
  const action = new Action();
  let circle = $state.raw<Circle | null>(null);
  let circleError = $state('');

  const isLocal = $derived(mode === 'local');
  const isReady = $derived(setup.hasGames && setup.listPlayers(setup.people).length > 0);

  async function prepare() {
    if (room) setup.edit(room);
    else await setup.restore();
    void loadMyCircle();
  }
  const ready = prepare();

  async function loadMyCircle() {
    circleError = '';
    try {
      circle = await loadCircle(myId);
      if (isLocal) setup.meta = await loadMeta(circle.people.map(({ id }) => id));
      setup.people = circle.people;
    } catch (error) {
      console.error(error);
      circleError = toUserMessage(error);
    }
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    void action.run(async () => {
      if (room) {
        await updateRoom(room.room.id, setup.toSettings());
        onsaved?.();
        return;
      }
      setup.save();
      if (mode === 'local') {
        await startLocalGame(setup);
        openView({ name: 'local' });
      } else {
        openView({ name: 'room', id: await createRoom(setup.toRoom(mode)) });
      }
    });
  }
</script>

<svelte:window ononline={() => void loadMyCircle()} />

<h1 class="mb-5">{TITLES[mode]}</h1>

{#await ready}
  <p class="text-muted" role="status">Preparando la mesa…</p>
{:then}
  <form class="grid max-w-3xl gap-4" onsubmit={submit}>
    {#if circleError}
      <div class="panel grid justify-items-start gap-3" role="alert">
        <p>{circleError}</p>
        <button type="button" class="btn btn-quiet" onclick={loadMyCircle}>Volver a intentarlo</button>
      </div>
    {/if}
    <LibraryPicker {setup} {circle} />
    <PlayerPicker {setup} {circle} {isLocal} />
    <section class="panel grid gap-5" aria-label="Filtros">
      <MoodFilters filters={setup.choices.filters} onfilter={(patch) => setup.filter(patch)} />
      <Switch
        label="Incluir juegos de fiesta de la app"
        hint="Impostor, Pictionary, Tabú y cinco más. No hace falta tener nada."
        checked={setup.choices.filters.includeBuiltinParty}
        onchange={(includeBuiltinParty) => setup.filter({ includeBuiltinParty })}
      />
      <div>
        <Switch
          label="Filtro parental"
          hint="Quita los juegos para mayores de 16. Se activa solo si entra alguien menor."
          checked={setup.hidesMature}
          onchange={(parentalFilter) => setup.filter({ parentalFilter })}
        />
        {#if setup.minors.length > 0 && !setup.hidesMature}
          <p class="notice-box mt-2 text-sm" role="status">
            Ojo: juega gente menor de 16 y pueden salir juegos para mayores.
          </p>
        {/if}
      </div>
    </section>
    <Fold label="Más filtros" summaryClass="btn btn-quiet w-fit">
      <div class="mt-3">
        <AdvancedFilters filters={setup.choices.filters} onfilter={(patch) => setup.filter(patch)} />
      </div>
    </Fold>
    <RulePicker {setup} {circle} {mode} isNew={room === null} />

    {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}
    <div class="flex flex-wrap gap-3">
      <button class="btn" disabled={!isReady || action.busy}>
        {action.busy ? 'Un momento…' : room ? 'Guardar' : isLocal ? 'Repartir las cartas' : 'Crear la sala'}
      </button>
      {#if room}
        <button type="button" class="btn btn-quiet" onclick={() => onsaved?.()}>Cancelar</button>
      {:else}
        <a class="btn btn-quiet" href={viewHash({ name: 'home', code: '' })}>Volver</a>
      {/if}
    </div>
  </form>
{/await}
