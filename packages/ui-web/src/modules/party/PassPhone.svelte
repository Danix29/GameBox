<script lang="ts">
  import type { Snippet } from 'svelte';
  import HoldToSee from './HoldToSee.svelte';

  const {
    name,
    progress = '',
    label,
    doneLabel = 'Ya lo he visto',
    ondone,
    children,
  }: {
    name: string;
    progress?: string;
    label?: string;
    doneLabel?: string;
    ondone: () => void;
    children: Snippet;
  } = $props();

  let hasSeen = $state(false);
</script>

<section class="mx-auto grid max-w-md gap-4">
  <div class="text-center" role="status">
    <p class="font-semibold">Pasa el móvil a</p>
    <h2 class="text-4xl break-words">{name}</h2>
    {#if progress}<p class="hint mt-1">{progress}</p>{/if}
  </div>
  <HoldToSee label={label ?? 'Mantén pulsado para ver tu rol'} onseen={() => (hasSeen = true)}>{@render children()}</HoldToSee>
  <button type="button" class="btn min-h-14 text-lg" disabled={!hasSeen} onclick={ondone}>{doneLabel}</button>
</section>
