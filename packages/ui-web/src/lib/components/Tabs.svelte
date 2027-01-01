<script lang="ts" generics="Id extends string">
  import { isReduced } from '../spring.ts';

  const {
    label,
    tabs,
    selected,
    panelId,
    onselect,
  }: {
    label: string;
    tabs: readonly { id: Id; label: string }[];
    selected: Id;
    /** The panel says `aria-labelledby="tab-{id}"`. */
    panelId: string;
    onselect: (id: Id) => void;
  } = $props();

  let list: HTMLElement;
  // On a phone some of them are out of sight: the chosen one never is.
  let isMoved = false;
  $effect(() => {
    const id = selected;
    // The first one is in sight until another is chosen.
    if (!isMoved && id === tabs[0]?.id) return;
    isMoved = true;
    // With the frame, which lays out the page anyway: measuring now would do it twice.
    const frame = requestAnimationFrame(() => {
      const tab = document.getElementById(`tab-${id}`);
      if (!tab) return;
      const middle = tab.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2;
      list.scrollTo({ left: middle, behavior: isReduced() ? 'auto' : 'smooth' });
    });
    return () => cancelAnimationFrame(frame);
  });

  /** Arrow keys move between tabs, as screen readers announce. */
  function onkeydown(event: KeyboardEvent) {
    const index = tabs.findIndex(({ id }) => id === selected);
    const target = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    const next = target === undefined ? undefined : tabs[target];
    if (!next) return;
    event.preventDefault();
    onselect(next.id);
    document.getElementById(`tab-${next.id}`)?.focus();
  }
</script>

<div bind:this={list} role="tablist" aria-label={label} class="tabs app-tabs">
  {#each tabs as { id, label: name } (id)}
    <button
      type="button"
      role="tab"
      id="tab-{id}"
      aria-selected={selected === id}
      aria-controls={panelId}
      tabindex={selected === id ? 0 : -1}
      onclick={() => onselect(id)}
      {onkeydown}
    >
      {name}
    </button>
  {/each}
</div>

<style>
  .tabs {
    position: relative;
    display: flex;
    gap: 1.25rem;
    margin-block: 1rem 1.25rem;
    overflow-x: auto;
    border-bottom: 1px solid var(--line);
    scrollbar-width: none;
  }

  [role='tab'] {
    position: relative;
    flex: none;
    min-height: 3rem;
    color: var(--muted);
    font-weight: 600;
    cursor: pointer;
  }

  [role='tab']:focus-visible {
    outline-offset: -3px;
  }

  [role='tab'][aria-selected='true'] {
    color: var(--accent-text);
  }

  [role='tab'][aria-selected='true']::after {
    content: '';
    position: absolute;
    inset: auto 0 0;
    height: 3px;
    background: currentcolor;
  }
</style>
