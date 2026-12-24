<script lang="ts">
  import { toasts } from '../toasts.svelte.ts';

  /** In the top layer, or an open dialog would cover it. */
  const raise = (node: HTMLElement) => {
    if (typeof node.showPopover === 'function') node.showPopover();
  };
</script>

<p class="sr-only" role="status">{toasts.current?.message ?? ''}</p>

{#key toasts.current}
  {#if toasts.current}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="toast"
      popover="manual"
      {@attach raise}
      onpointerenter={() => toasts.hold()}
      onpointerleave={() => toasts.release()}
      onfocusin={() => toasts.hold()}
      onfocusout={() => toasts.release()}
    >
      <span class="min-w-0 break-words" aria-hidden="true">{toasts.current.message}</span>
      {#if toasts.current.action}
        <button type="button" class="act" onclick={() => toasts.act()}>{toasts.current.action.label}</button>
      {/if}
    </div>
  {/if}
{/key}

<style>
  .toast {
    position: fixed;
    inset: auto 0 calc(4.75rem + var(--dock, 0px) + env(safe-area-inset-bottom));
    display: flex;
    align-items: center;
    gap: 1rem;
    width: fit-content;
    max-width: min(30rem, calc(100vw - 2rem));
    margin: 0 auto;
    padding: 0.75rem 1rem;
    border: 0;
    border-radius: var(--radius);
    background: var(--ink);
    color: var(--ground);
    font-weight: 600;
    transition:
      transform 220ms var(--ease-out),
      opacity 160ms var(--ease-out);
  }

  @starting-style {
    .toast {
      transform: translateY(1rem);
      opacity: 0;
    }
  }

  .act {
    flex: none;
    min-height: 2.75rem;
    margin-block: -0.5rem;
    padding-inline: 0.5rem;
    font-weight: 700;
    text-decoration: underline;
    text-underline-offset: 4px;
    cursor: pointer;
  }

  .act:focus-visible {
    outline-color: currentcolor;
  }

  @media (min-width: 768px) {
    .toast {
      bottom: calc(1.5rem + var(--dock, 0px));
    }
  }
</style>
