<script lang="ts" module>
  /** Who is using the tool. */
  export interface Crew {
    /** My name in the room. Empty with a single phone. */
    me: string;
    /** Names of the room, to fill in the players. Null with a single phone. */
    names: readonly string[] | null;
  }
</script>

<script lang="ts" generics="S, A">
  import type { Snippet } from 'svelte';
  import { LocalBoard, type Board, type Logic } from '../../lib/board.svelte.ts';
  import LoadFailed from '../../lib/components/LoadFailed.svelte';
  import SoundButton from '../../lib/components/SoundButton.svelte';
  import ToolHeader from '../../lib/components/ToolHeader.svelte';
  import { toolboxHash, type TableTool } from '../../lib/toolbox-view.ts';
  import { keepAwake } from '../../lib/wake-lock.ts';

  const {
    title,
    tool,
    game,
    roomId,
    logic,
    seed,
    children,
  }: {
    title: string;
    tool: TableTool;
    /** What the server calls its rooms. */
    game: 'dice' | 'score' | 'counters' | 'clock';
    roomId: string | null;
    logic: Logic<S, A>;
    /** What there is the first time. */
    seed: () => S;
    children: Snippet<[Board<S, A>, Crew]>;
  } = $props();

  const ALONE: Crew = { me: '', names: null };
  let isSharing = $state(false);
  // Nobody touches the phone while it is somebody else's turn.
  $effect(keepAwake);
  // svelte-ignore state_referenced_locally
  const opening = LocalBoard.open(tool, logic, seed);
</script>

<ToolHeader {title} area="mesa">
  <SoundButton />
  {#if roomId === null}
    <button type="button" class="btn btn-quiet" onclick={() => (isSharing = true)}>Sincronizar en sala</button>
  {/if}
</ToolHeader>

{#await opening}
  <p class="text-muted" role="status">Poniendo la mesa…</p>
{:then board}
  {#if roomId === null}
    {@render children(board, ALONE)}
  {:else}
    {#await import('./LiveTool.svelte') then { default: LiveTool }}
      {#key roomId}
        <LiveTool
          {roomId}
          {game}
          {logic}
          seed={() => board.state}
          exitHash={toolboxHash({ name: 'table', tool, roomId: null })}
          {children}
        />
      {/key}
    {:catch}
      <p role="alert">Para entrar en la sala hace falta conexión. Recarga la página cuando la tengas.</p>
    {/await}
  {/if}
{/await}

{#if isSharing}
  {#await import('../../lib/live/LiveDoor.svelte') then { default: LiveDoor }}
    <LiveDoor {game} onclose={() => (isSharing = false)} />
  {:catch}
    <LoadFailed onclose={() => (isSharing = false)} />
  {/await}
{/if}
