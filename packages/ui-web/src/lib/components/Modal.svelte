<script lang="ts">
  import type { Snippet } from 'svelte';
  import { enterDialog, leaveDialog } from '../music/dock.ts';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import Icon from './Icon.svelte';

  const {
    title,
    onclose,
    isDirty = false,
    children,
  }: {
    title: string;
    onclose: () => void;
    /** With something typed and not saved, it asks before closing. */
    isDirty?: boolean;
    children: Snippet;
  } = $props();

  const id = $props.id();
  let dialog: HTMLDialogElement;
  let isAsking = $state(false);
  let startedOutside = false;
  $effect(() => {
    dialog.showModal();
    enterDialog(dialog);
  });

  function askToClose() {
    if (isDirty) isAsking = true;
    else dialog.close();
  }

  /** The Escape key and the button of the phone. A file picker also sends one when it closes. */
  function oncancel(event: Event) {
    if (event.target !== dialog || !isDirty) return;
    event.preventDefault();
    isAsking = true;
  }

  /** The dark area around it belongs to the dialog, so only the position tells them apart. */
  function isOutside({ target, clientX, clientY }: MouseEvent): boolean {
    if (target !== dialog) return false;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    return clientX < left || clientX > right || clientY < top || clientY > bottom;
  }

  /** Not an animation: it runs just before the dialog leaves the page. */
  function leave(node: HTMLElement) {
    leaveDialog(node);
    return { duration: 0 };
  }
</script>

<!-- Escape does the same with the keyboard. -->
<dialog
  bind:this={dialog}
  onclose={(event) => event.target === dialog && onclose()}
  {oncancel}
  onpointerdown={(event) => (startedOutside = isOutside(event))}
  onclick={(event) => startedOutside && isOutside(event) && askToClose()}
  out:leave|global
  aria-labelledby="{id}-title"
  class="modal app-sheet"
>
  <!-- Always within reach, also at the end of a long sheet. -->
  <div class="closer">
    <button type="button" class="btn btn-quiet border-0 px-3" aria-label="Cerrar" onclick={askToClose}>
      <Icon name="close" size={18} />
    </button>
  </div>
  <h2 id="{id}-title" class="mb-4 min-h-11 pt-1 pr-14 text-[1.75rem] leading-none tracking-tight break-words">{title}</h2>
  {@render children()}
  {#if isAsking}
    <ConfirmDialog
      title="¿Salir sin guardar?"
      body="Se perderá lo que has cambiado."
      confirmLabel="Salir sin guardar"
      cancelLabel="Seguir aquí"
      onconfirm={() => {
        dialog.close();
        return Promise.resolve();
      }}
      onclose={() => (isAsking = false)}
    />
  {/if}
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

  .closer {
    position: sticky;
    top: 0;
    z-index: 2;
    display: grid;
    justify-items: end;
    height: 0;
    margin-right: -0.5rem;
  }

  .closer > :global(.btn) {
    height: var(--control);
    background: var(--ground);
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
