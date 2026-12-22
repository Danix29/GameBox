<script lang="ts">
  import { createWerewolf, werewolfSchema, type Werewolf } from '@gamebox/core/party/werewolf';
  import type { PackCard } from '@gamebox/core/party/types';
  import type { Seat } from '@gamebox/core/table/seats';
  import { LocalBoard } from '../../lib/board.svelte.ts';
  import { revealRound, type LiveView } from '../../lib/live/api.ts';
  import LiveStage from '../../lib/live/LiveStage.svelte';
  import type { LiveTable } from '../../lib/live/table.svelte.ts';
  import { dropTool, readTool, writeTool } from '../../lib/tool-store.ts';
  import { readChoices, type Company } from './choices.ts';
  import { loadCards } from './deck.ts';
  import HoldToSee from './HoldToSee.svelte';
  import { toVillage, VILLAGE, WOLVES, type Village, type WolfAction } from './logic.ts';
  import Outcome from './Outcome.svelte';
  import { packs } from './packs.svelte.ts';
  import RevealWhenOver from './RevealWhenOver.svelte';
  import { ROLES } from './roles.ts';
  import VillageMirror from './VillageMirror.svelte';
  import WerewolfGame from './WerewolfGame.svelte';
  import WolfCard from './WolfCard.svelte';

  const {
    table,
    view,
    players,
    company,
    onagain,
  }: {
    table: LiveTable;
    view: LiveView;
    players: readonly Seat[];
    company: Company;
    onagain: (() => void) | undefined;
  } = $props();

  const narrator = $derived(
    [view.my_secret, ...Object.values(view.secrets ?? {})].find((secret) => secret?.game === 'hombres_lobo' && secret.role === 'narrator'),
  );
  const roles = $derived(narrator && 'roles' in narrator ? narrator.roles : null);
  const isNarrator = $derived(view.my_secret?.game === 'hombres_lobo' && view.my_secret.role === 'narrator');
  const nameOf = (id: string) => table.nameOf(id);

  /** The whole story lives only on the phone of whoever tells it. */
  async function openStory(): Promise<LocalBoard<Werewolf, WolfAction> | null> {
    if (!isNarrator || !roles) return null;
    const key = `wolves:${view.room.id}`;
    const saved = await readTool(key, werewolfSchema);
    const ids = Object.keys(roles).sort().join();
    const isSame = saved?.players.every(({ id, role }) => roles[id] === role) && saved.players.map(({ id }) => id).sort().join() === ids;
    if (!isSame) await dropTool(key);
    const seats = players.filter(({ id }) => roles[id] !== undefined);
    const story = await LocalBoard.open(key, WOLVES, () => createWerewolf(seats, seats.map(({ id }) => roles[id] ?? 'villager'), 'night'));
    void writeTool(key, story.state);
    return story;
  }
  const opening = openStory();

  let stories = $state.raw<readonly PackCard[]>([]);
  void readChoices('hombres_lobo')
    .then((choices) => loadCards('hombres_lobo', choices, packs.rows ?? [], company))
    .then((cards) => (stories = cards), (error: unknown) => console.warn('No stories', error));

  const START: Village = { phase: 'night', outIds: [], winner: null };
</script>

{#await opening then story}
  <LiveStage {table} logic={VILLAGE} round={view.room.round} seed={() => (story ? toVillage(story.state) : START)}>
    {#snippet children(board)}
      {const village = $derived(board.state)}
      <RevealWhenOver {table} isOver={village.phase === 'over'} reveal={() => revealRound(view.room.id)} />
      {#if story}
        <VillageMirror {story} {board} />
        <WerewolfGame board={story} {stories} {onagain} />
      {:else if village.phase === 'over'}
        <Outcome title={village.winner === 'wolves' ? 'Ganan los lobos' : 'Gana el pueblo'} againLabel="Otra partida" {onagain}>
          {#if roles}
            <ul class="grid gap-1">
              {#each Object.entries(roles) as [id, role] (id)}<li><strong>{nameOf(id)}</strong>, {ROLES[role].name.toLowerCase()}</li>{/each}
            </ul>
          {/if}
        </Outcome>
      {:else}
        <section class="mx-auto grid max-w-md gap-5">
          <h2 class="text-center" role="status">
            {#if village.outIds.includes(view.my_member_id)}
              Estás fuera: ni una palabra
            {:else}
              {village.phase === 'night' ? 'Es de noche. Cierra los ojos' : 'Es de día. Buscad a los lobos'}
            {/if}
          </h2>
          <HoldToSee label="Mantén pulsado para ver tu rol"><WolfCard secret={view.my_secret} {nameOf} /></HoldToSee>
          <ul class="flex flex-wrap justify-center gap-2" aria-label="El pueblo">
            {#each players as { id, name } (id)}
              <li class={['rounded-full border-2 border-line px-3 py-1.5 font-semibold break-words', { 'line-through opacity-50': village.outIds.includes(id) }]}>{name}</li>
            {/each}
          </ul>
        </section>
      {/if}
    {/snippet}
  </LiveStage>
{/await}
