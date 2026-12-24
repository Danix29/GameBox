<script lang="ts">
  import { SESSION_MINUTES_MAX, SESSION_NOTES_MAX, type PlaySession, type Visibility } from '@gamebox/core';
  import { untrack } from 'svelte';
  import { Action } from '../../lib/action.svelte.ts';
  import Chip from '../../lib/components/Chip.svelte';
  import { db } from '../../lib/db.ts';
  import { options, VISIBILITY_LABELS } from '../../lib/labels.ts';
  import { librarySync } from '../../lib/library-sync.svelte.ts';
  import { loadCircle, type Circle } from '../../lib/people.ts';
  import { takePlayDraft } from '../../lib/play-draft.ts';
  import { playsRemote } from '../../lib/plays-api.ts';
  import { isPendingPlay, queuePlay } from '../../lib/plays-db.ts';
  import { preferences } from '../../lib/preferences.svelte.ts';
  import { session as account } from '../../lib/session.svelte.ts';
  import {
    fromDraft,
    fromSession,
    nameStrangers,
    rankByScore,
    toInput,
    toLocalInput,
    type PlayerRow,
    type PlayFields,
  } from './form.ts';
  import GamePicker from './GamePicker.svelte';
  import { FUN_LABELS, WEIGHT_LABELS } from './labels.ts';
  import PlayersEditor from './PlayersEditor.svelte';
  import Rating from './Rating.svelte';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import { keepUnfinished, readUnfinished } from './unfinished.ts';
  import { openView, viewHash } from './view.ts';

  const MINUTES = [30, 45, 60, 90, 120];

  const { myId, session }: { myId: string; session: PlaySession | null } = $props();

  const me = { id: untrack(() => myId), name: account.profile?.display_name ?? 'Yo' };
  const original = untrack(() => session);
  /** The same for every attempt, so that saving twice writes one match down. */
  const clientId = original?.client_id ?? crypto.randomUUID();
  const isPending = original === null || isPendingPlay(original);

  let fields = $state<PlayFields>(original ? fromSession(original) : fromDraft(null, me, new Date()));
  let circle = $state.raw<Circle | null>(null);
  /** A match saved with details shows them, whatever the mode of the app. */
  let chosenDetail = $state<boolean | null>(
    original?.participants.some(
      ({ rank, score, faction_or_role }) =>
        (rank ?? 1) > 1 || score !== null || faction_or_role !== null,
    ) || null,
  );
  const isAdvanced = $derived(chosenDetail ?? preferences.uiMode === 'advanced');
  const saving = new Action();

  const mine = $derived(fields.players.find(({ profileId }) => profileId === me.id));
  const hasScores = $derived(fields.players.filter(({ score }) => score !== null).length > 1);

  let wasRecovered = $state(false);
  /** What the form looked like before anyone touched it. Null until it is known. */
  let untouched = $state<string | null>(null);

  function start(next: PlayFields) {
    fields = next;
    if (circle) adoptCircle(circle);
    untouched = JSON.stringify(fields);
  }

  if (!original) {
    void takePlayDraft().then((draft) => {
      const unfinished = draft ? null : readUnfinished(sessionStorage, me.id);
      start(unfinished ?? fromDraft(draft, me, new Date()));
      if (fields.players.some(({ score }) => score !== null)) chosenDetail = true;
      wasRecovered = unfinished !== null;
    });
    $effect(() => {
      const current = JSON.stringify(fields);
      if (untouched !== null && current !== untouched) keepUnfinished(sessionStorage, me.id, $state.snapshot(fields));
    });
  }

  function forget() {
    if (original) return;
    // Also stops the effect above from keeping it again.
    untouched = null;
    keepUnfinished(sessionStorage, me.id, null);
  }
  function startOver() {
    forget();
    wasRecovered = false;
    start(fromDraft(null, me, new Date()));
  }
  loadCircle(me.id).then(adoptCircle, (error: unknown) => console.warn('No people', error));

  function adoptCircle(loaded: Circle) {
    circle = loaded;
    // Whoever is already in a saved match may stay in it.
    if (original) return;
    fields.players = nameStrangers(fields.players, new Set([me.id, ...loaded.people.map(({ id }) => id)]));
  }

  const change = (key: string, patch: Partial<PlayerRow>) => {
    fields.players = fields.players.map((player) =>
      player.key === key ? { ...player, ...patch } : player,
    );
  };

  /** Whoever wins comes first: a place that says otherwise is out of date. */
  const toggleWinner = ({ key, isWinner }: PlayerRow) =>
    change(key, { isWinner: !isWinner, rank: isWinner ? null : 1 });

  function setGroup(groupId: string | null) {
    fields.groupId = groupId;
    fields.visibility = groupId ? 'group' : fields.visibility === 'group' ? 'friends' : fields.visibility;
  }

  const save = (event: SubmitEvent) => {
    event.preventDefault();
    return saving.run(async () => {
      const payload = toInput(clientId, $state.snapshot(fields) as PlayFields, new Date());
      if (isPending) {
        const names = Object.fromEntries(
          fields.players.flatMap(({ profileId, name }) => (profileId ? [[profileId, name]] : [])),
        );
        const game = $state.snapshot(fields.game);
        await queuePlay(db, { payload, game, names }, original !== null);
        // It is safe on the device: sending it does not hold anyone up.
        void librarySync.request();
      } else {
        await playsRemote.update(original.id, payload);
        await librarySync.request();
      }
      forget();
      toasts.show(navigator.onLine ? 'Partida guardada.' : 'Partida guardada. Se enviará cuando haya conexión.');
      openView({ name: 'tab', tab: 'historial' });
    });
  };
</script>

<h1 class="mb-5">{original ? 'Editar partida' : 'Apuntar partida'}</h1>

{#if wasRecovered}
  <div class="notice-box mb-4 flex max-w-3xl flex-wrap items-center justify-between gap-3" role="status">
    <p>Hemos recuperado la partida que dejaste a medias.</p>
    <button type="button" class="btn btn-quiet" onclick={startOver}>Empezar de cero</button>
  </div>
{/if}

<form class="grid max-w-3xl gap-4" onsubmit={save}>
  <section class="panel grid gap-4" aria-label="Juego">
    <GamePicker game={fields.game} onpick={(game) => (fields.game = game)} />
  </section>

  <section class="panel grid gap-5" aria-label="Personas">
    <PlayersEditor
      {me}
      {circle}
      groupId={fields.groupId}
      players={fields.players}
      onchange={(players) => (fields.players = players)}
      ongroup={setGroup}
    />
  </section>

  <section class="panel grid gap-5" aria-label="Resultado">
    <fieldset>
      <legend class="mb-2 text-lg font-semibold">¿Cómo ha ido?</legend>
      <div class="flex flex-wrap gap-2">
        <Chip pressed={!fields.isCoop} onclick={() => (fields.isCoop = false)}>Competitiva</Chip>
        <Chip pressed={fields.isCoop} onclick={() => (fields.isCoop = true)}>Cooperativa</Chip>
      </div>
    </fieldset>

    {#if fields.isCoop}
      <div class="flex flex-wrap gap-2" role="group" aria-label="Resultado">
        <Chip pressed={fields.coopWon === true} onclick={() => (fields.coopWon = fields.coopWon === true ? null : true)}>
          Hemos ganado
        </Chip>
        <Chip pressed={fields.coopWon === false} onclick={() => (fields.coopWon = fields.coopWon === false ? null : false)}>
          Hemos perdido
        </Chip>
      </div>
      <label class="field max-w-sm">
        Dificultad
        <input class="input" bind:value={fields.difficulty} maxlength="60" placeholder="Normal, heroica, nivel 4…" autocomplete="off" />
      </label>
    {:else if fields.players.length > 1 && !isAdvanced}
      <fieldset class="grid gap-2">
        <legend class="mb-2 font-semibold">¿Quién ha ganado?</legend>
        <div class="flex flex-wrap gap-2">
          {#each fields.players as player (player.key)}
            <Chip pressed={player.isWinner} onclick={() => toggleWinner(player)}>
              <span class="truncate">{player.name}</span>
            </Chip>
          {/each}
        </div>
      </fieldset>
    {/if}

    {#if isAdvanced && fields.players.length > 0}
      <ul class="grid gap-3" aria-label="Detalle por persona">
        {#each fields.players as player (player.key)}
          <li class={['row', { short: fields.isCoop || fields.players.length === 1 }]}>
            <span class="min-w-0 self-center font-semibold break-words">{player.name}</span>
            {#if !fields.isCoop && fields.players.length > 1}
              <div class="justify-self-end">
                <Chip pressed={player.isWinner} onclick={() => toggleWinner(player)}>
                  Gana<span class="sr-only"> {player.name}</span>
                </Chip>
              </div>
              <label class="field">
                Puesto
                <input class="input" type="number" min="1" max="30" value={player.rank}
                  onchange={({ currentTarget: { valueAsNumber: rank } }) =>
                    change(player.key, { rank: Number.isNaN(rank) ? null : rank, isWinner: rank === 1 })} />
              </label>
            {/if}
            <label class="field">
              Puntos
              <input class="input" type="number" step="any" value={player.score}
                onchange={({ currentTarget: { valueAsNumber: score } }) =>
                  change(player.key, { score: Number.isNaN(score) ? null : score })} />
            </label>
            <label class="field">
              Facción o papel
              <input class="input" maxlength="60" autocomplete="off" value={player.role}
                onchange={({ currentTarget }) => change(player.key, { role: currentTarget.value })} />
            </label>
          </li>
        {/each}
      </ul>
      {#if !fields.isCoop && hasScores}
        <button type="button" class="btn btn-quiet justify-self-start" onclick={() => (fields.players = rankByScore(fields.players))}>
          Ordenar por puntos
        </button>
      {/if}
    {/if}
  </section>

  <section class="panel grid gap-5" aria-label="Tiempo y opinión">
    <fieldset class="grid gap-2">
      <legend class="mb-2 text-lg font-semibold">¿Cuánto ha durado?</legend>
      <div class="flex flex-wrap items-end gap-2">
        {#each MINUTES as minutes (minutes)}
          <Chip pressed={fields.minutes === minutes} onclick={() => (fields.minutes = fields.minutes === minutes ? null : minutes)}>
            {minutes}<span class="sr-only"> minutos</span>
          </Chip>
        {/each}
        <label class="field w-28">
          <span class="hint">Otros minutos</span>
          <input class="input" type="number" min="1" max={SESSION_MINUTES_MAX} bind:value={fields.minutes} />
        </label>
      </div>
    </fieldset>
    {#if mine}
      <div class="flex flex-wrap gap-x-8 gap-y-4">
        <Rating legend="¿Te ha gustado?" labels={FUN_LABELS} value={mine.fun} onchange={(fun) => change(mine.key, { fun })} />
        <Rating legend="¿Te ha parecido difícil?" labels={WEIGHT_LABELS} value={mine.weight} onchange={(weight) => change(mine.key, { weight })} />
      </div>
    {/if}
    {#if isAdvanced}
      {#each fields.players.filter(({ key }) => key !== mine?.key) as player (player.key)}
        <Rating legend="¿Le ha gustado a {player.name}?" labels={FUN_LABELS} value={player.fun} onchange={(fun) => change(player.key, { fun })} />
      {/each}
    {/if}
  </section>

  <section class="panel grid gap-5" aria-label="Cuándo y quién lo ve">
    <div class="grid gap-4 sm:grid-cols-2">
      <label class="field">
        Cuándo
        <input class="input" type="datetime-local" bind:value={fields.playedAt} max={toLocalInput(new Date())} required />
      </label>
      <label class="field">
        Quién puede verla
        <select class="input" value={fields.visibility} onchange={({ currentTarget }) => (fields.visibility = currentTarget.value as Visibility)}>
          {#each options(VISIBILITY_LABELS) as [value, label] (value)}
            {#if value !== 'group' || fields.groupId}
              <option {value}>{value === 'group' ? 'La gente del grupo' : label}</option>
            {/if}
          {/each}
        </select>
        {#if fields.visibility === 'private'}
          <span class="hint">No cuenta para las clasificaciones ni para el resto de jugadores.</span>
        {/if}
      </label>
    </div>
    <label class="field">
      Notas
      <textarea class="input min-h-24 py-2.5" bind:value={fields.notes} maxlength={SESSION_NOTES_MAX}></textarea>
      <span class="hint">Solo las veis quienes habéis jugado.</span>
    </label>
  </section>

  {#if saving.error}<p class="text-danger" role="alert">{saving.error}</p>{/if}
  <div class="flex flex-wrap gap-3">
    <button class="btn" disabled={saving.busy}>{saving.busy ? 'Guardando…' : 'Guardar partida'}</button>
    <button type="button" class="btn btn-quiet" aria-expanded={isAdvanced} onclick={() => (chosenDetail = !isAdvanced)}>
      {isAdvanced ? 'Menos detalle' : 'Puestos, puntos y facciones'}
    </button>
    <a class="btn btn-quiet" href={viewHash({ name: 'tab', tab: 'historial' })} onclick={forget}>Cancelar</a>
  </div>
</form>

<style>
  .row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.625rem;
    align-items: end;
    padding-bottom: 0.75rem;
    border-bottom: 1px solid var(--line);
  }

  .row > :last-child {
    grid-column: 1 / -1;
  }

  .row:last-child {
    border-bottom: 0;
  }

  @media (min-width: 768px) {
    .row {
      grid-template-columns: minmax(7rem, 1fr) auto 5rem 6rem minmax(8rem, 1fr);
      border-bottom: 0;
      padding-bottom: 0;
    }

    .short {
      grid-template-columns: minmax(7rem, 1fr) 6rem minmax(8rem, 1fr);
    }

    .row > :last-child {
      grid-column: auto;
    }
  }
</style>
