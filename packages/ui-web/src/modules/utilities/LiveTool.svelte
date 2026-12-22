<script lang="ts" generics="S, A">
  import type { Snippet } from 'svelte';
  import type { Board, Logic } from '../../lib/board.svelte.ts';
  import type { LiveGame } from '../../lib/live/api.ts';
  import LiveRoom from '../../lib/live/LiveRoom.svelte';
  import LiveStage from '../../lib/live/LiveStage.svelte';
  import type { Crew } from './ToolShell.svelte';

  const {
    roomId,
    game,
    logic,
    seed,
    exitHash,
    children: tool,
  }: {
    roomId: string;
    game: LiveGame;
    logic: Logic<S, A>;
    seed: () => S;
    exitHash: string;
    children: Snippet<[Board<S, A>, Crew]>;
  } = $props();
</script>

<LiveRoom {roomId} {game} {exitHash}>
  {#snippet children(table)}
    <LiveStage {table} {logic} {seed}>
      {#snippet children(board)}
        {@render tool(board, {
          me: table.nameOf(table.view?.my_member_id ?? ''),
          names: table.view?.members.map(({ name }) => name) ?? null,
        })}
      {/snippet}
    </LiveStage>
  {/snippet}
</LiveRoom>
