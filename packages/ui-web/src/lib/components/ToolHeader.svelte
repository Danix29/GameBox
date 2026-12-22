<script lang="ts">
  import type { Snippet } from 'svelte';
  import { toolboxHash, type Area } from '../toolbox-view.ts';

  const { title, area, children }: { title: string; area: Area; children?: Snippet } = $props();
</script>

<header class="mb-5 flex flex-wrap items-center gap-3">
  <a class="btn btn-quiet px-3" href={toolboxHash({ name: 'menu', area, code: '' })} aria-label="Volver a Utilitarios">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M14.500 3.500l3.500 3.500-5 5 5 5-3.500 3.500L6 12z" />
    </svg>
  </a>
  <h1 class="min-w-0 flex-1 basis-36 text-[1.625rem] break-words">{title}</h1>
  {@render children?.()}
</header>
