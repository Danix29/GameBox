<script lang="ts">
  import { Action } from '../../lib/action.svelte.ts';
  import type { LiveTable } from '../../lib/live/table.svelte.ts';

  const { table, isOver, reveal }: { table: LiveTable; isOver: boolean; reveal: () => Promise<unknown> } = $props();

  const action = new Action();
  const isPending = $derived(isOver && table.view?.is_host === true && !table.view.room.is_revealed);
  const run = () =>
    void action.run(async () => {
      await reveal();
      await table.refresh();
    });

  // Only the server can show the cards of the rest, and only when the host says so.
  $effect(() => {
    if (isPending && table.isConnected) run();
  });
</script>

{#if isPending && action.error}
  <div class="panel mb-4 grid justify-items-start gap-3" role="alert">
    <p>{action.error}</p>
    <button type="button" class="btn" onclick={run}>Destapar las cartas</button>
  </div>
{/if}
