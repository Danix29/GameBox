<script lang="ts">
  import type { BuiltinSlug } from '@gamebox/core/constants';
  import LiveRoom from '../../lib/live/LiveRoom.svelte';
  import { toolboxHash } from '../../lib/toolbox-view.ts';
  import type { Company } from './choices.ts';
  import LiveMatch from './LiveMatch.svelte';

  const { game, roomId, company }: { game: BuiltinSlug; roomId: string; company: Company } = $props();
</script>

<LiveRoom {roomId} {game} exitHash={toolboxHash({ name: 'party', game, roomId: null })}>
  {#snippet children(table)}
    {#if table.view?.room.game === game}<LiveMatch {game} {table} view={table.view} {company} />{/if}
  {/snippet}
</LiveRoom>
