<script lang="ts">
  import type { CrossplayEntry } from '@gamebox/core';
  import { library } from '../../lib/library.svelte.ts';

  type Row = Omit<CrossplayEntry, 'game_id'>;
  let { rows = $bindable() }: { rows: Row[] } = $props();

  const GROUPS = [1, 2, 3, 4];
  const platforms = $derived(library.platforms.filter(({ family }) => family !== 'physical'));

  function assign(platformId: string, group: number) {
    const others = rows.filter((row) => row.platform_id !== platformId);
    rows = group === 0 ? others : [...others, { platform_id: platformId, platform_group_id: group }];
  }
</script>

<p class="hint">Pon la misma letra a las plataformas que pueden jugar juntas.</p>
<div class="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
  {#each platforms as { id, name } (id)}
    <label class="flex items-center justify-between gap-3">
      {name}
      <select
        class="input w-auto"
        value={rows.find((row) => row.platform_id === id)?.platform_group_id ?? 0}
        onchange={(event) => assign(id, Number(event.currentTarget.value))}
      >
        <option value={0}>No</option>
        {#each GROUPS as group (group)}<option value={group}>{'ABCD'[group - 1]}</option>{/each}
      </select>
    </label>
  {/each}
</div>
