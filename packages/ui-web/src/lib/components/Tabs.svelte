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
    gap: 0.5rem;
    margin-block: 1.25rem 0.75rem;
    padding-bottom: 0.25rem;
    overflow-x: auto;
    scrollbar-width: none;
  }

  [role='tab'] {
    flex: none;
    min-height: var(--control);
    padding-inline: 1rem;
    border: 2px solid var(--line);
    border-radius: 999px;
    background: var(--surface);
    font-family: var(--font-display);
    font-weight: 600;
    cursor: pointer;
  }

  [role='tab'][aria-selected='true'] {
    border-color: var(--section, var(--red));
    background: var(--section, var(--red));
    color: #ffffff;
  }
</style>
