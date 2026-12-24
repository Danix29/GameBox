<script lang="ts">
  import type { PersonRef } from '@gamebox/core/hangouts/expenses';
  import type { Hangouts } from '@gamebox/core/hangouts/plans';
  import {
    championOf,
    createKnockout,
    createLeague,
    KNOCKOUT_MAX,
    LEAGUE_MAX,
    rankLeague,
    recordResult,
    type Bracket,
    type TournamentMatch,
  } from '@gamebox/core/hangouts/tournament';
  import { shuffle } from '@gamebox/core/random';
  import { Action } from '../../lib/action.svelte.ts';
  import Chip from '../../lib/components/Chip.svelte';
  import ConfirmDialog from '../../lib/components/ConfirmDialog.svelte';
  import Modal from '../../lib/components/Modal.svelte';
  import Switch from '../../lib/components/Switch.svelte';
  import { effects } from '../../lib/effects.svelte.ts';
  import { UserError } from '../../lib/errors.ts';
  import { share } from '../../lib/share.ts';
  import KnockoutView from './KnockoutView.svelte';
  import LeagueView from './LeagueView.svelte';
  import PeoplePicker from './PeoplePicker.svelte';
  import ResultForm from './ResultForm.svelte';
  import type { HangoutStore } from './store.svelte.ts';

  const { store, crowd }: { store: HangoutStore; crowd: readonly PersonRef[] } = $props();

  type Row = Hangouts['tournaments'][number];
  let openId = $state<string | null>(null);
  let isCreating = $state(false);
  let deleting = $state.raw<Row | null>(null);
  let picked = $state.raw<TournamentMatch | null>(null);
  const rows = $derived(store.value?.tournaments ?? []);
  const open = $derived(rows.find(({ id }) => id === openId) ?? null);

  let title = $state('');
  let format = $state<Bracket['format']>('knockout');
  // svelte-ignore state_referenced_locally
  let people = $state.raw<PersonRef[]>([...crowd]);
  let isShuffled = $state(true);
  const creating = new Action();
  const progressOf = ({ matches }: Bracket) => {
    // A bye has no rival: nobody plays it.
    const real = matches.filter(({ home, away, winner: won }) => !(won !== null && (home === null || away === null)));
    return `${real.filter(({ home_score }) => home_score !== null).length} de ${real.length} partidos jugados`;
  };
  function shareTable({ title: name, bracket }: Row) {
    const champion = championOf(bracket);
    const lines =
      bracket.format === 'league'
        ? rankLeague(bracket).map(({ player, points }, index) => `${index + 1}. ${player.name}, ${points} puntos`)
        : [progressOf(bracket)];
    void share({ title: name, text: [champion ? `${name}: gana ${champion.name}` : name, ...lines].join('\n') });
  }

  const create = (event: SubmitEvent) => {
    event.preventDefault();
    void creating.run(async () => {
      const order = isShuffled ? shuffle(people, Math.random) : people;
      const bracket = format === 'knockout' ? createKnockout(order) : createLeague(order);
      if (!bracket) throw new UserError(`Hacen falta entre 2 y ${format === 'knockout' ? KNOCKOUT_MAX : LEAGUE_MAX} participantes.`);
      const data = { id: crypto.randomUUID(), title: title.trim(), bracket };
      await store.change({ type: 'tournament', data, base: null });
      [openId, isCreating, title] = [data.id, false, ''];
    });
  };

  async function record(tournament: Row, home: number | null, away: number | null, winner: string | null) {
    if (!picked) return;
    const bracket = recordResult(tournament.bracket, picked.id, home, away, winner);
    picked = null;
    if (bracket === tournament.bracket) return;
    const { id, title: name, updated_at } = tournament;
    if (championOf(bracket) && !championOf(tournament.bracket)) effects.play('match');
    await store.change({ type: 'tournament', data: { id, title: name, bracket }, base: updated_at });
  }
</script>

{#if open}
  {const champion = $derived(championOf(open.bracket))}
  <div class="mb-4 flex flex-wrap items-center gap-3">
    <h2 class="min-w-0 flex-1 basis-48 break-words">{open.title}</h2>
    <button type="button" class="btn btn-quiet" onclick={() => shareTable(open)}>Compartir</button>
    <button type="button" class="btn btn-quiet" onclick={() => (openId = null)}>Todos los torneos</button>
  </div>
  {#if champion}
    <p class="mb-4 bg-accent p-5 text-center text-3xl font-bold break-words text-on-accent" role="status">Gana {champion.name}</p>
  {/if}
  {#if open.bracket.format === 'knockout'}
    <KnockoutView bracket={open.bracket} onpick={(match) => (picked = match)} />
  {:else}
    <LeagueView bracket={open.bracket} onpick={(match) => (picked = match)} />
  {/if}
  {#if picked}
    {const tournament = $derived(open)}
    <Modal title="Resultado" onclose={() => (picked = null)}>
      <ResultForm bracket={tournament.bracket} match={picked} onsave={(home, away, winner) => void record(tournament, home, away, winner)} />
    </Modal>
  {/if}
{:else}
  <button type="button" class="btn" onclick={() => (isCreating = true)}>Crear torneo</button>
  {#if rows.length === 0}<p class="mt-4">Eliminatoria para una tarde o liga para todo el mes: elige quién juega y sale el cuadro.</p>{/if}
  <ul class="mt-4 grid gap-3 md:grid-cols-2">
    {#each rows as row (row.id)}
      {const champion = $derived(championOf(row.bracket))}
      <li class="panel grid gap-2">
        <h2 class="text-lg break-words">{row.title}</h2>
        <p class="hint">
          {row.bracket.format === 'knockout' ? 'Eliminatoria' : 'Liga'} de {row.bracket.players.length}.
          {champion ? `Ganó ${champion.name}` : progressOf(row.bracket)}
        </p>
        <div class="flex gap-2">
          <button type="button" class="btn" aria-label="Abrir {row.title}" onclick={() => (openId = row.id)}>Abrir</button>
          {#if row.can_manage}<button type="button" class="btn btn-quiet" aria-label="Borrar {row.title}" onclick={() => (deleting = row)}>Borrar</button>{/if}
        </div>
      </li>
    {/each}
  </ul>
{/if}

{#if isCreating}
  <Modal title="Crear torneo" isDirty={title.trim() !== ''} onclose={() => (isCreating = false)}>
    <form class="grid gap-5" onsubmit={create}>
      <label class="field">Nombre<input class="input" bind:value={title} maxlength="80" autocomplete="off" required /></label>
      <div class="flex flex-wrap gap-2" role="group" aria-label="Formato">
        <Chip pressed={format === 'knockout'} onclick={() => (format = 'knockout')}>Eliminatoria</Chip>
        <Chip pressed={format === 'league'} onclick={() => ((format = 'league'), (people = people.slice(0, LEAGUE_MAX)))}>Liga, todos contra todos</Chip>
      </div>
      <PeoplePicker label="Participantes ({people.length})" {crowd} chosen={people} max={format === 'knockout' ? KNOCKOUT_MAX : LEAGUE_MAX} onchange={(next) => (people = next)} />
      <Switch
        label="Sortear los cruces"
        hint="Si no, se respeta el orden de la lista y los primeros se cruzan más tarde."
        checked={isShuffled}
        onchange={(checked) => (isShuffled = checked)}
      />
      {#if creating.error}<p class="text-danger" role="alert">{creating.error}</p>{/if}
      <button class="btn justify-self-start" disabled={creating.busy}>Hacer el cuadro</button>
    </form>
  </Modal>
{/if}
{#if deleting}
  {const { id, title: name } = $derived(deleting)}
  <ConfirmDialog
    title="¿Borrar «{name}»?"
    body="Se pierden el cuadro y los resultados."
    confirmLabel="Borrar"
    onconfirm={() => store.change({ type: 'delete', kind: 'tournament', id })}
    onclose={() => (deleting = null)}
  />
{/if}
