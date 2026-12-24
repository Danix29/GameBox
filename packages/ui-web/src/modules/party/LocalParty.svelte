<script lang="ts">
  import type { BuiltinSlug } from '@gamebox/core/constants';
  import type { PackCard } from '@gamebox/core/party/types';
  import { PARTY_RULES } from '@gamebox/core/party/types';
  import { createSeats } from '@gamebox/core/table/seats';
  import NameList from '../../lib/components/NameList.svelte';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import { nextName, readNames, saveNames } from '../../lib/names.ts';
  import { readChoices, saveChoices, type Choices, type Company } from './choices.ts';
  import { CARDS, CODENAMES, SECRET, WHO, WOLVES } from './logic.ts';
  import { dealMatch, LocalMatch } from './match.svelte.ts';
  import Setup from './Setup.svelte';

  const { game, company }: { game: BuiltinSlug; company: Company } = $props();

  // svelte-ignore state_referenced_locally
  const table = new LocalMatch(game);
  let names = $state.raw<string[]>([]);
  let choices = $state.raw<Choices | null>(null);
  /** The words of the last deal, to play again without going back to the settings. */
  let cards: readonly PackCard[] | null = null;
  const match = $derived(table.match);
  const players = $derived(createSeats(names));

  const opening = (async () => {
    const [known, last] = await Promise.all([readNames(), readChoices(game), table.restore()]);
    names = known;
    while (names.length < PARTY_RULES[game].minPlayers) names = [...names, nextName(names)];
    choices = last;
  })();

  function start(deck: readonly PackCard[], chosen: Choices) {
    cards = deck;
    choices = chosen;
    void Promise.all([saveNames(players.map(({ name }) => name)), saveChoices(game, chosen)]);
    table.set(dealMatch(game, players, deck, chosen, Math.random));
  }
  function stop() {
    const { match: stopped } = table;
    table.set(null);
    toasts.show('Partida terminada.', { label: 'Deshacer', run: () => table.set(stopped) });
  }
  function again() {
    if (cards && choices) start(cards, choices);
    else table.set(null);
  }
</script>

{#snippet failed()}
  <p role="alert">No se ha podido abrir el juego. Comprueba la conexión y recarga la página.</p>
{/snippet}

{#await opening}
  <p class="text-muted" role="status">Repartiendo…</p>
{:then}
  {#if match === null}
    {#if choices}
      <Setup {game} {players} {choices} {company} onchange={(next) => (choices = next)} onstart={start}>
        <NameList {names} min={PARTY_RULES[game].minPlayers} max={PARTY_RULES[game].maxPlayers} onchange={(next) => (names = next)} />
      </Setup>
    {/if}
  {:else}
    {#if match.kind === 'secret'}
      {const { secrets, places } = $derived(match)}
      {#await import('./SecretGame.svelte') then { default: SecretGame }}
        <SecretGame
          board={table.board(SECRET, match.state)}
          isSpy={game === 'espia'}
          me={null}
          secretOf={(id) => secrets[id] ?? null}
          {secrets}
          {places}
          onagain={again}
        />
      {:catch}{@render failed()}{/await}
    {:else if match.kind === 'cards'}
      {#await import('./CardGame.svelte') then { default: CardGame }}
        <CardGame {game} board={table.board(CARDS, match.state)} me={null} table={null} draw={table.draw} onagain={again} />
      {:catch}{@render failed()}{/await}
    {:else if match.kind === 'who'}
      {#await import('./WhoAmIGame.svelte') then { default: WhoAmIGame }}
        <WhoAmIGame board={table.board(WHO, match.state)} me={null} characters={match.characters} onagain={again} />
      {:catch}{@render failed()}{/await}
    {:else if match.kind === 'codenames'}
      {const { key } = $derived(match)}
      {#await import('./CodenamesGame.svelte') then { default: CodenamesGame }}
        <CodenamesGame
          board={table.board(CODENAMES, match.state)}
          role="both"
          team={null}
          {key}
          people={match.people}
          reveal={async (index) => key[index] ?? 'neutral'}
          onagain={again}
        />
      {:catch}{@render failed()}{/await}
    {:else}
      {#await import('./WerewolfGame.svelte') then { default: WerewolfGame }}
        <WerewolfGame board={table.board(WOLVES, match.state)} stories={match.stories} onagain={again} />
      {:catch}{@render failed()}{/await}
    {/if}
    <button type="button" class="btn btn-quiet mx-auto mt-8 flex" onclick={stop}>Terminar y cambiar los ajustes</button>
  {/if}
{/await}
