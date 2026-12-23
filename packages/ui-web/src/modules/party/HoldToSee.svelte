<script lang="ts">
  import type { Snippet } from 'svelte';

  const {
    label = 'Mantén pulsado para ver',
    isLow = false,
    onseen,
    children,
  }: { label?: string; /** Leaves room for something else on the screen. */ isLow?: boolean; onseen?: () => void; children: Snippet } = $props();

  let isHeld = $state(false);

  function show(event: PointerEvent & { currentTarget: HTMLElement }) {
    event.preventDefault();
    // The finger may slide out of the card without letting go.
    event.currentTarget.setPointerCapture(event.pointerId);
    isHeld = true;
  }
  function hide() {
    if (!isHeld) return;
    isHeld = false;
    onseen?.();
  }
  function onkey(event: KeyboardEvent, isDown: boolean) {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    if (isDown) isHeld = true;
    else hide();
  }
</script>

<svelte:window onblur={hide} />

<!-- What is hidden is not even in the page until someone holds it. -->
<button
  type="button"
  class={['card', { 'is-held': isHeld, 'is-low': isLow }]}
  onpointerdown={show}
  onpointerup={hide}
  onpointercancel={hide}
  oncontextmenu={(event) => event.preventDefault()}
  onkeydown={(event) => onkey(event, true)}
  onkeyup={(event) => onkey(event, false)}
  onblur={hide}
>
  {#if isHeld}
    <span class="grid gap-2" aria-live="assertive">{@render children()}</span>
  {:else}
    <svg width="44" height="44" viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true">
      <path d="M12 5c5.500 0 9 4.500 10.500 7C21 14.500 17.500 19 12 19S3 14.500 1.500 12C3 9.500 6.500 5 12 5zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z" />
    </svg>
    <span class="text-xl font-semibold">{label}</span>
  {/if}
</button>

<style>
  .card {
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 0.75rem;
    width: 100%;
    min-height: 15rem;
    padding: 1.5rem;
    border-radius: var(--radius);
    background: var(--accent);
    color: var(--on-accent);
    text-align: center;
    overflow-wrap: anywhere;
    cursor: pointer;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }

  .card.is-low {
    min-height: 6.5rem;
    padding: 0.5rem;
    gap: 0;
  }

  .card.is-held {
    background: var(--soft);
    color: var(--on-soft);
  }
</style>
