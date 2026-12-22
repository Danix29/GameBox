<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';

  const { title, onclose, children }: { title: string; onclose: () => void; children: Snippet } =
    $props();

  const id = $props.id();
  let dialog: HTMLDialogElement;
  $effect(() => dialog.showModal());
</script>

<dialog
  bind:this={dialog}
  {onclose}
  aria-labelledby="{id}-title"
  class="panel m-auto max-h-[calc(100dvh-2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-[min(48rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain text-ink"
>
  <div class="mb-4 flex items-start justify-between gap-3">
    <h2 id="{id}-title" class="min-w-0 pt-2 break-words">{title}</h2>
    <button type="button" class="btn btn-quiet px-3" aria-label="Cerrar" onclick={() => dialog.close()}>
      <Icon name="close" size={18} />
    </button>
  </div>
  {@render children()}
</dialog>
