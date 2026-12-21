<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { IconName } from '../icons.ts';
  import Icon from './Icon.svelte';

  const {
    title,
    icon,
    color,
    ink = '#ffffff',
    heading,
    body,
    children,
  }: {
    title: string;
    icon: IconName;
    color: string;
    ink?: string;
    heading: string;
    body: string;
    children?: Snippet;
  } = $props();
</script>

<h1>{title}</h1>
<section class="panel mt-6 flex max-w-2xl flex-col items-start gap-5 sm:flex-row sm:items-center">
  <div class="lid" style:background={color} style:color={ink}>
    <Icon name={icon} size={56} />
  </div>
  <div class="grid gap-1.5">
    <h2>{heading}</h2>
    <p class="text-muted">{body}</p>
    {#if children}<div class="mt-2 flex flex-wrap gap-3">{@render children()}</div>{/if}
  </div>
</section>

<style>
  /* An open box seen from above: the inner edge is the cardboard rim. */
  .lid {
    display: grid;
    place-items: center;
    flex: none;
    width: 8rem;
    height: 8rem;
    border-radius: 1rem;
    box-shadow:
      inset 0 0 0 6px rgb(255 255 255 / 0.25),
      0 6px 0 rgb(0 0 0 / 0.25);
  }
</style>
