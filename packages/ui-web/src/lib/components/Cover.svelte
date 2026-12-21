<script lang="ts">
  import type { Game } from '@gamebox/core';
  import { manualCoverUrl } from '../manual-covers.ts';

  const { game }: { game: Pick<Game, 'title' | 'normalized_title' | 'cover_url'> } = $props();

  const LIDS = ['--red', '--blue', '--green', '--purple'] as const;

  let brokenUrl = $state('');
  const url = $derived(game.cover_url === brokenUrl ? null : game.cover_url);
  const isManual = $derived(url?.startsWith('manual-covers/') ?? false);
  /** Stable color per title, so a game keeps the same box everywhere. */
  const lid = $derived(
    LIDS[[...game.normalized_title].reduce((sum, char) => sum + char.charCodeAt(0), 0) % LIDS.length],
  );
  // BoardGameGeek images do not allow CORS; the other hosts do, and need it to be cached well.
  const crossorigin = $derived(url?.includes('geekdo-images') ? undefined : ('anonymous' as const));
</script>

{#snippet image(src: string)}
  <img
    {src}
    {crossorigin}
    alt=""
    loading="lazy"
    decoding="async"
    referrerpolicy="no-referrer"
    onerror={() => (brokenUrl = game.cover_url ?? '')}
  />
{/snippet}

<!-- The drawn lid stays behind the picture, so there is always a cover, also offline. -->
<div class="cover" style:background="var({lid})">
  <span aria-hidden="true">{game.title}</span>
  {#if url && isManual}
    {#await manualCoverUrl(url) then src}{@render image(src)}{:catch}{/await}
  {:else if url}
    {@render image(url)}
  {/if}
</div>

<style>
  .cover {
    position: relative;
    display: grid;
    place-items: center;
    aspect-ratio: 2 / 3;
    overflow: hidden;
    border-radius: 0.875rem;
    color: #ffffff;
    box-shadow:
      inset 0 0 0 5px rgb(255 255 255 / 0.25),
      0 5px 0 rgb(0 0 0 / 0.25);
  }

  span {
    display: -webkit-box;
    padding: 0.875rem;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 6;
    line-clamp: 6;
    font-family: var(--font-display);
    font-weight: 600;
    line-height: 1.15;
    text-align: center;
    overflow-wrap: anywhere;
  }

  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    /* Hides the broken-image icon and text while the lid shows through. */
    color: transparent;
  }
</style>
