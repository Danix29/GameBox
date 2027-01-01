<script lang="ts">
  import type { Box } from '../../../lib/bookcase.ts';
  import { manualCoverUrl } from '../../../lib/manual-covers.ts';
  import Spine from './Spine.svelte';

  const { box, room }: { box: Box; room: number } = $props();
  const { game } = $derived(box.entry);
  let isBroken = $state(false);
  const crossorigin = $derived(game.cover_url?.includes('geekdo-images') ? undefined : ('anonymous' as const));
</script>

{#snippet lid(src: string)}
  <span class="lid">
    <img {src} {crossorigin} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" style:max-height="{box.size.tall}px" onerror={() => (isBroken = true)} />
  </span>
{/snippet}

<!-- The picture decides the shape of the box, so nothing of it is cut. -->
{#if isBroken || !game.cover_url}
  <span class="plain" style:width="{Math.round(room * 0.86)}px" style:height="{box.size.tall}px">
    <Spine {box} lies length={room} thick={34} />
  </span>
{:else if game.cover_url.startsWith('manual-covers/')}
  {#await manualCoverUrl(game.cover_url) then src}{@render lid(src)}{:catch}{/await}
{:else}{@render lid(game.cover_url)}{/if}

<style>
  .lid,
  .plain {
    position: relative;
    display: block;
    border-radius: 2px;
    box-shadow:
      0 0 0 0.5px rgb(0 0 0 / 0.5),
      3px 1px 5px rgb(0 0 0 / 0.55),
      0 5px 4px -2px rgb(0 0 0 / 0.7);
  }

  img {
    display: block;
    width: auto;
    max-width: 100%;
    height: auto;
    min-width: 4rem;
    min-height: 4rem;
    border-radius: 2px;
    color: transparent;
  }

  .lid::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 2px;
    background:
      var(--wear-front) 0 0 / 100% 100%,
      var(--linen) 0 0 / 48px,
      linear-gradient(115deg, rgb(255 255 255 / 0.2) 0, transparent 26%),
      linear-gradient(transparent 60%, rgb(0 0 0 / 0.22));
    box-shadow:
      inset 1px 1px 0 rgb(255 255 255 / 0.28),
      inset -1px -1px 1px rgb(0 0 0 / 0.4);
  }
</style>
