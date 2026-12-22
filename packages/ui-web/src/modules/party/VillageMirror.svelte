<script lang="ts">
  import type { Werewolf } from '@gamebox/core/party/werewolf';
  import type { Board } from '../../lib/board.svelte.ts';
  import { toVillage, type Village } from './logic.ts';

  const { story, board }: { story: { readonly state: Werewolf }; board: Board<Village, never> } = $props();

  // Whatever the narrator does, the village only hears who is out.
  $effect(() => {
    const next = toVillage(story.state);
    if (JSON.stringify(next) !== JSON.stringify(board.state)) board.replace(next);
  });
</script>
