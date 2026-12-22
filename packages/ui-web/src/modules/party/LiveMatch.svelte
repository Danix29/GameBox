<script lang="ts">
  import type { BuiltinSlug } from '@gamebox/core/constants';
  import { createCardRound } from '@gamebox/core/party/card-round';
  import { createBoard } from '@gamebox/core/party/codenames';
  import { createSecretRound } from '@gamebox/core/party/secret-round';
  import type { PackCard } from '@gamebox/core/party/types';
  import { createWhoAmI } from '@gamebox/core/party/who-am-i';
  import type { Seat } from '@gamebox/core/table/seats';
  import { Action } from '../../lib/action.svelte.ts';
  import { dealRound, drawCard, revealCard, revealRound, type LiveView } from '../../lib/live/api.ts';
  import LiveStage from '../../lib/live/LiveStage.svelte';
  import type { LiveTable } from '../../lib/live/table.svelte.ts';
  import { readChoices, saveChoices, type Choices, type Company } from './choices.ts';
  import { loadCards } from './deck.ts';
  import { CARDS, CODENAMES, SECRET, WHO } from './logic.ts';
  import { packs } from './packs.svelte.ts';
  import RevealWhenOver from './RevealWhenOver.svelte';
  import Setup from './Setup.svelte';
  import { teamName } from './team-colors.ts';

  const {
    game,
    table,
    view,
    company: mine,
  }: { game: BuiltinSlug; table: LiveTable; view: LiveView; company: Company } = $props();

  const room = $derived(view.room);
  const shown = $derived(room.public_state);
  const company = $derived<Company>({ ...mine, hasMinors: mine.hasMinors || view.has_minor });
  const everyone = $derived<Seat[]>(view.members.map(({ id, name }) => ({ id, name: name.slice(0, 40) })));
  // The host of the werewolves tells the story.
  const players = $derived(
    game === 'hombres_lobo' ? everyone.filter(({ id }) => !view.members.some((member) => member.id === id && member.is_host)) : everyone,
  );
  const dealt = $derived(everyone.filter(({ id }) => view.members.some((member) => member.id === id && member.plays)));
  const isCards = $derived(game === 'tabu' || game === 'pictionary' || game === 'mimica');

  let choices = $state.raw<Choices | null>(null);
  let isSettingUp = $state(false);
  const dealing = new Action();
  // svelte-ignore state_referenced_locally
  void readChoices(game).then((last) => (choices = last));

  const deal = (cards: readonly PackCard[], chosen: Choices) =>
    dealing.run(async () => {
      choices = chosen;
      // Before asking: the round arrives at the same time as the answer, and needs the teams.
      await saveChoices(game, chosen);
      const [red = [], blue = []] = chosen.teams;
      await dealRound(room.id, {
        tier: chosen.tier,
        cards,
        options: { impostors: chosen.impostors, showsHint: chosen.showsHint, red, blue },
      });
      await table.refresh();
      isSettingUp = false;
    });
  // With people coming and going, the settings are the place to look at the teams again.
  const onagain = $derived(
    view.is_host
      ? async () => {
          if (!choices) return;
          const hasSameTeams = choices.teams.length === 0 || players.every(({ id }) => choices?.teams.some((team) => team.includes(id)));
          const isDealt =
            hasSameTeams && (await deal(await loadCards(game, choices, packs.rows ?? [], company), choices));
          if (!isDealt) isSettingUp = true;
        }
      : undefined,
  );

  function seedCards() {
    if (!choices) return null;
    const teams = choices.teams
      .map((ids, index) => ({ name: teamName(index), players: ids.flatMap((id) => players.find((player) => player.id === id) ?? []) }))
      .filter((team) => team.players.length > 0);
    return teams.length < 2 ? null : createCardRound(teams, choices);
  }
  function seedSecret() {
    if (!choices || dealt.length < 3) return null;
    const round = createSecretRound(dealt, choices.minutes, Math.random);
    return { ...round, starterId: shown.starter_id ?? round.starterId };
  }
  function seedBoard() {
    if (!shown.words || !shown.starts) return null;
    const board = createBoard(shown.words, shown.starts);
    return { ...board, revealed: shown.revealed ?? board.revealed };
  }

  const namesOf = (ids: readonly string[] = []) => ids.map((id) => table.nameOf(id));
  const characters = $derived.by(() => {
    const all = [view.my_secret, ...Object.values(view.secrets ?? {})];
    return Object.assign({}, ...all.map((secret) => (secret?.game === 'quien_soy' ? secret.others : {}))) as Record<string, string>;
  });
  const boardKey = $derived.by(() => {
    for (const secret of [view.my_secret, ...Object.values(view.secrets ?? {})]) {
      if (secret?.game === 'codenames' && secret.role === 'spymaster') return secret.key;
    }
    return null;
  });
  const reveal = () => revealRound(room.id);
</script>

{#snippet waiting()}
  <p class="text-center text-lg text-muted" role="status">Repartiendo…</p>
{/snippet}

{#if view.is_host && (room.round === 0 || isSettingUp)}
  {#if choices}
    <Setup
      {game}
      {players}
      {choices}
      {company}
      busy={dealing.busy}
      error={dealing.error}
      onchange={(next) => (choices = next)}
      onstart={(cards, chosen) => void deal(cards, chosen)}
    >
      <div>
        <h2 class="mb-2 text-lg">En la sala</h2>
        <ul class="flex flex-wrap gap-2">
          {#each players as { id, name } (id)}<li class="rounded-full border-2 border-line px-3 py-1.5 font-semibold break-words">{name}</li>{/each}
        </ul>
        {#if game === 'hombres_lobo'}<p class="hint mt-2">Tú narras la partida: no llevas carta.</p>{/if}
      </div>
    </Setup>
  {/if}
  {#if room.round > 0}
    <button type="button" class="btn btn-quiet mt-4" onclick={() => (isSettingUp = false)}>Volver a la partida</button>
  {/if}
{:else if room.round === 0}
  <p class="text-center text-lg" role="status">Quien creó la sala está eligiendo las palabras y los equipos.</p>
{:else}
  {#key room.round}
    {#if game === 'impostor' || game === 'espia'}
      <LiveStage {table} logic={SECRET} round={room.round} seed={seedSecret} {waiting}>
        {#snippet children(board)}
          <RevealWhenOver {table} isOver={board.state.phase === 'result'} {reveal} />
          {#await import('./SecretGame.svelte') then { default: SecretGame }}
            <SecretGame
              {board}
              isSpy={game === 'espia'}
              me={view.my_member_id}
              secretOf={() => view.my_secret}
              secrets={view.secrets}
              places={shown.places ?? []}
              {onagain}
            />
          {/await}
        {/snippet}
      </LiveStage>
    {:else if isCards}
      <LiveStage {table} logic={CARDS} round={room.round} seed={seedCards} {waiting}>
        {#snippet children(board)}
          {#await import('./CardGame.svelte') then { default: CardGame }}
            <CardGame {game} {board} me={view.my_member_id} {table} draw={() => drawCard(room.id)} {onagain} />
          {/await}
        {/snippet}
      </LiveStage>
    {:else if game === 'quien_soy'}
      <LiveStage {table} logic={WHO} round={room.round} seed={() => (dealt.length < 2 ? null : createWhoAmI(dealt, 'ask'))} {waiting}>
        {#snippet children(board)}
          <RevealWhenOver {table} isOver={board.state.phase === 'over'} {reveal} />
          {#await import('./WhoAmIGame.svelte') then { default: WhoAmIGame }}
            <WhoAmIGame {board} me={view.my_member_id} {characters} {onagain} />
          {/await}
        {/snippet}
      </LiveStage>
    {:else if game === 'codenames'}
      {const secret = $derived(view.my_secret?.game === 'codenames' ? view.my_secret : null)}
      <LiveStage {table} logic={CODENAMES} round={room.round} seed={seedBoard} {waiting}>
        {#snippet children(board)}
          <RevealWhenOver {table} isOver={board.state.winner !== null} {reveal} />
          {#await import('./CodenamesGame.svelte') then { default: CodenamesGame }}
            <CodenamesGame
              {board}
              role={secret?.role ?? 'watch'}
              team={secret?.team ?? null}
              key={boardKey}
              people={{ red: namesOf(shown.red), blue: namesOf(shown.blue) }}
              reveal={(index) => revealCard(room.id, index)}
              {onagain}
            />
          {/await}
        {/snippet}
      </LiveStage>
    {:else}
      {#await import('./LiveWerewolf.svelte') then { default: LiveWerewolf }}
        <LiveWerewolf {table} {view} {players} {company} {onagain} />
      {/await}
    {/if}
  {/key}
  {#if view.is_host}
    <button type="button" class="btn btn-quiet mx-auto mt-8 flex" onclick={() => (isSettingUp = true)}>Repartir de nuevo o cambiar los ajustes</button>
  {/if}
{/if}
