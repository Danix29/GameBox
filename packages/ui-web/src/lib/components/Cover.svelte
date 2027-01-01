<script lang="ts">
  import type { Game } from '@gamebox/core';
  import { manualCoverUrl } from '../manual-covers.ts';

  const { game }: { game: Pick<Game, 'title' | 'cover_url'> } = $props();

  let brokenUrl = $state('');
  const url = $derived(game.cover_url === brokenUrl ? null : game.cover_url);
  /** On a thumbnail the title would not be readable. */
  const initial = $derived([...game.title.trim()][0]?.toLocaleUpperCase('es') ?? '');
  /** What failed without connection deserves another try when it comes back. */
  const retryOnline = () => {
    const retry = () => (brokenUrl = '');
    addEventListener('online', retry);
    return () => removeEventListener('online', retry);
  };
  const isManual = $derived(url?.startsWith('manual-covers/') ?? false);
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
<div class="cover game-cover">
  <span class="title" aria-hidden="true">{game.title}</span>
  <span class="initial" aria-hidden="true">{initial}</span>
  {#if url && isManual}
    {#await manualCoverUrl(url) then src}{@render image(src)}{:catch}{/await}
  {:else if url}
    {@render image(url)}
  {/if}
  {#if brokenUrl}<span hidden {@attach retryOnline}></span>{/if}
</div>

<style>
  .cover {
    container-type: inline-size;
    position: relative;
    display: grid;
    place-items: center;
    /* Whoever shows it large and wide sets its own. */
    aspect-ratio: var(--cover-ratio, 2 / 3);
    overflow: hidden;
    border-radius: var(--radius);
    background: var(--soft);
    color: var(--on-soft);
  }

  /* Where the title is already written below, a skin may ask only for its initial. */
  .title {
    display: var(--lid-title, -webkit-box);
    padding: 0.625rem;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 6;
    line-clamp: 6;
    font-weight: 600;
    line-height: 1.15;
    text-align: center;
    overflow-wrap: anywhere;
  }

  .initial {
    display: var(--lid-initial, none);
    font-size: var(--lid-size, 1.5rem);
    font-weight: 600;
  }

  @container (max-width: 5.5rem) {
    .title {
      display: none;
    }

    .initial {
      display: block;
      font-size: 1.5rem;
    }
  }

  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: 50% 25%;
    /* Hides the broken-image icon and text while the lid shows through. */
    color: transparent;
  }
</style>
