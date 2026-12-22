<script lang="ts" generics="S, A">
  import type { Snippet } from 'svelte';
  import type { Board, Logic } from '../board.svelte.ts';
  import { LiveBoard, type LiveTable } from './table.svelte.ts';

  const {
    table,
    logic,
    round = 0,
    seed,
    children,
    waiting,
  }: {
    table: LiveTable;
    logic: Logic<S, A>;
    round?: number;
    /** What the host puts on the table when there is nothing on it. Null to wait. */
    seed: () => S | null;
    children: Snippet<[Board<S, A>]>;
    waiting?: Snippet;
  } = $props();

  // One board for each round: whoever uses this gives it a key.
  // svelte-ignore state_referenced_locally
  const board = new LiveBoard(table, logic, round);

  $effect(() => board.open());
  $effect(() => {
    void [table.view, table.present];
    board.meet();
  });
  $effect(() => {
    if (table.isConnected) board.greet();
  });
  $effect(() => {
    if (!board.isReady || board.state !== null || !table.view?.is_host) return;
    const state = seed();
    if (state !== null) board.replace(state);
  });
</script>

{#if board.state !== null}
  {@render children(board as Board<S, A>)}
{:else if waiting}
  {@render waiting()}
{:else}
  <p class="text-muted" role="status">Poniendo la mesa…</p>
{/if}
