<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { IconName } from '../icons.ts';
  import Icon from './Icon.svelte';

  const {
    title,
    icon,
    heading,
    body,
    children,
  }: {
    title: string;
    icon: IconName;
    heading: string;
    body: string;
    children?: Snippet;
  } = $props();
</script>

<h1>{title}</h1>
<section class="mt-6 flex max-w-2xl flex-col items-start gap-5 sm:flex-row sm:items-center">
  <div class="lid">
    <Icon name={icon} size={48} />
  </div>
  <div class="grid gap-1.5">
    <h2>{heading}</h2>
    <p class="text-muted">{body}</p>
    {#if children}<div class="mt-2 flex flex-wrap gap-3">{@render children()}</div>{/if}
  </div>
</section>

<style>
  .lid {
    display: grid;
    place-items: center;
    flex: none;
    width: 7rem;
    height: 7rem;
    border-radius: var(--radius);
    background: var(--accent);
    color: var(--on-accent);
  }
</style>
