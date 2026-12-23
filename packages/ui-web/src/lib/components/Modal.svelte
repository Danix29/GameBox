<script lang="ts">
  import type { Snippet } from 'svelte';
  import { enterDialog, leaveDialog } from '../music/dock.ts';
  import Icon from './Icon.svelte';

  const { title, onclose, children }: { title: string; onclose: () => void; children: Snippet } =
    $props();

  const id = $props.id();
  let dialog: HTMLDialogElement;
  $effect(() => {
    dialog.showModal();
    enterDialog(dialog);
  });

  /** Not an animation: it runs just before the dialog leaves the page. */
  function leave(node: HTMLElement) {
    leaveDialog(node);
    return { duration: 0 };
  }
</script>

<dialog
  bind:this={dialog}
  {onclose}
  out:leave|global
  aria-labelledby="{id}-title"
  class="modal"
>
  <div class="mb-4 flex items-start justify-between gap-3">
    <h2 id="{id}-title" class="min-w-0 pt-1 text-[1.75rem] leading-none tracking-tight break-words">{title}</h2>
    <button type="button" class="btn btn-quiet flex-none border-0 px-3" aria-label="Cerrar" onclick={() => dialog.close()}>
      <Icon name="close" size={18} />
    </button>
  </div>
  {@render children()}
</dialog>

<style>
  .modal {
    max-width: none;
    width: 100%;
    max-height: calc(100dvh - 1.5rem - env(safe-area-inset-top));
    margin: auto 0 0;
    padding: 1.25rem 1.25rem calc(1.25rem + var(--dock, 0px) + env(safe-area-inset-bottom));
    scroll-padding-bottom: var(--dock, 0px);
    overflow-y: auto;
    overscroll-behavior: contain;
    border-top: 1px solid var(--line);
    background: var(--ground);
    color: var(--ink);
    transition:
      transform 260ms var(--ease-out),
      opacity 200ms var(--ease-out);
  }

  /* On a phone it comes up from the bottom, near the thumb. */
  @starting-style {
    .modal[open] {
      transform: translateY(4rem);
      opacity: 0;
    }
  }

  @media (min-width: 640px) {
    .modal {
      width: min(48rem, calc(100vw - 3rem));
      max-height: calc(100dvh - 3rem);
      margin: auto;
      padding: 1.75rem 1.75rem calc(1.75rem + var(--dock, 0px));
      border: 1px solid var(--line);
      border-radius: var(--radius);
    }
  }
</style>
