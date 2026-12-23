<script lang="ts" generics="Id extends string">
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

  /** Arrow keys move between tabs, as screen readers announce. */
  function onkeydown(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    const index = tabs.findIndex(({ id }) => id === selected);
    const next = tabs[(index + step + tabs.length) % tabs.length];
    if (!next) return;
    onselect(next.id);
    document.getElementById(`tab-${next.id}`)?.focus();
  }
</script>

<div role="tablist" aria-label={label} class="tabs">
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
