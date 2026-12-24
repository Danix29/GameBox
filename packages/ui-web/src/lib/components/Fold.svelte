<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    label,
    summary,
    children,
    open = $bindable(false),
    class: className = '',
    summaryClass = 'w-fit cursor-pointer py-1 font-semibold',
  }: {
    label?: string;
    /** When the line has more than text. */
    summary?: Snippet;
    children: Snippet;
    open?: boolean;
    class?: string;
    summaryClass?: string;
  } = $props();

  /** Once opened it stays, so that closing it loses nothing. */
  let wasOpened = $state(open);
</script>

<!-- What nobody has unfolded is not even built. -->
<details class={className} bind:open>
  <!-- The tap arrives before the browser opens it, so it never opens empty. -->
  <summary class={summaryClass} onclick={() => (wasOpened = true)}>
    {#if summary}{@render summary()}{:else}{label}{/if}
  </summary>
  {#if wasOpened || open}{@render children()}{/if}
</details>
