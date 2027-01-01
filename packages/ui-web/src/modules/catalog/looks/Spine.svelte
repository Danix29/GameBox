<script lang="ts">
  import { inkOf, letteringOf, paperOf, type Box } from '../../../lib/bookcase.ts';
  import Icon from '../../../lib/components/Icon.svelte';
  import { manualCoverUrl } from '../../../lib/manual-covers.ts';

  const { box, lies = false, length, thick }: { box: Box; lies?: boolean; length: number; thick: number } = $props();

  /** How much of its size a letter takes along the line, in each printing. */
  const PRINTS = [0.52, 0.87, 0.5, 0.66, 0.56] as const;
  const EDGES_PX = 16;
  const SEATS_PX = 56;

  const { game, specs } = $derived(box.entry);
  const print = $derived(Math.floor(box.seed * 485) % PRINTS.length);
  /** As in any shop, the side says for how many it is. */
  const seats = $derived.by(() => {
    const { min_players: min, max_players: max } = specs;
    if (lies || box.size.kind === 'case' || max === null) return '';
    return min === null || min === max ? String(max) : `${min}-${max}`;
  });
  const text = $derived(letteringOf(game.title, length - (seats ? SEATS_PX : EDGES_PX), thick, PRINTS[print] ?? 0.6));

  let isBroken = $state(false);
  const url = $derived(isBroken ? null : game.cover_url);
  const crossorigin = $derived(url?.includes('geekdo-images') ? undefined : ('anonymous' as const));
</script>

{#snippet art(src: string)}
  <img {src} {crossorigin} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror={() => (isBroken = true)} />
{/snippet}

<!-- The side of a box goes on with the picture of its lid. -->
<span class={['side', `print-${print}`, `is-${box.size.kind}`, { lies, 'has-art': url }]} style:--ink={inkOf(box)} style:--paper={paperOf(box)} style:--worn="{Math.floor(box.seed * 311) % 3 * 50}%">
  {#if url?.startsWith('manual-covers/')}
    {#await manualCoverUrl(url) then src}{@render art(src)}{:catch}{/await}
  {:else if url}{@render art(url)}{/if}
  <span class={['name', { 'is-double': text.lines === 2 }]} style:font-size="{text.size.toFixed(1)}px"><span>{game.title}</span></span>
  {#if box.size.kind !== 'case'}<span class="worn"></span>{/if}
  {#if seats}<span class="seats" aria-hidden="true"><Icon name="meeple" size={10} />{seats}</span>{/if}
</span>

<style>
  .side {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    overflow: hidden;
    /* The paper only mixes with the picture of its own box. */
    isolation: isolate;
    border-radius: 1.5px;
    background: var(--ink);
    color: #ffffff;
    /* Printed, and so a little less white than the screen. */
    text-shadow: 0 1px 1px rgb(0 0 0 / 0.5);
  }

  /* A strip of the edge of the lid, stretched over the side. */
  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    color: transparent;
    object-fit: cover;
    object-position: 0 50%;
  }

  @supports (object-view-box: inset(0)) {
    img {
      object-fit: fill;
      object-view-box: inset(4% 82% 4% 5%);
    }

    .lies img {
      object-view-box: inset(78% 4% 7% 4%);
    }
  }

  /* Multiplied, nothing ends up paler than the paper: white letters are read over any picture. */
  .has-art::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 1;
    background: var(--paper);
    mix-blend-mode: multiply;
  }

  /* Light from above and a bit from the left, the edges worn round, and the line where the lid ends. */
  .side::after {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 3;
    background:
      linear-gradient(90deg, rgb(255 255 255 / 0.34) 0, rgb(255 255 255 / 0.1) 1.5px, transparent 16%, transparent 72%, rgb(0 0 0 / 0.34) 100%),
      linear-gradient(rgb(255 255 255 / 0.2) 0, transparent 2px, transparent 55%, rgb(0 0 0 / 0.3) 100%);
  }

  .is-big::after,
  .is-medium::after {
    background:
      linear-gradient(90deg, transparent calc(92% - 1px), rgb(0 0 0 / 0.55) calc(92% - 1px) 92%, rgb(255 255 255 / 0.2) 92% calc(92% + 1px), transparent calc(92% + 1px)),
      linear-gradient(90deg, rgb(255 255 255 / 0.34) 0, rgb(255 255 255 / 0.1) 1.5px, transparent 16%, transparent 72%, rgb(0 0 0 / 0.34) 100%),
      linear-gradient(rgb(255 255 255 / 0.2) 0, transparent 2px, transparent 55%, rgb(0 0 0 / 0.3) 100%);
  }

  .lies::after {
    background:
      linear-gradient(transparent calc(90% - 1px), rgb(0 0 0 / 0.5) calc(90% - 1px) 90%, rgb(255 255 255 / 0.16) 90% calc(90% + 1px), transparent calc(90% + 1px)),
      linear-gradient(rgb(255 255 255 / 0.34) 0, rgb(255 255 255 / 0.08) 1.5px, transparent 35%, rgb(0 0 0 / 0.36) 100%),
      linear-gradient(90deg, rgb(255 255 255 / 0.1) 0, transparent 3px, transparent 92%, rgb(0 0 0 / 0.25) 100%);
  }

  /* The clear plastic of a case, with the light along its fold. */
  .is-case::after {
    background:
      linear-gradient(90deg, rgb(255 255 255 / 0.42) 0 1px, rgb(255 255 255 / 0.05) 2px, rgb(255 255 255 / 0.2) 28%, transparent 36%, transparent 78%, rgb(0 0 0 / 0.38) 100%),
      linear-gradient(rgb(255 255 255 / 0.25) 0, transparent 3px, transparent calc(100% - 3px), rgb(0 0 0 / 0.4) 100%);
  }

  /* Linen paper, and its corners rubbed by the years. */
  .worn {
    position: absolute;
    inset: 0;
    z-index: 4;
    background:
      var(--wear-side) var(--worn) 0 / 300% 100%,
      var(--linen) 0 0 / 48px;
    opacity: 0.8;
  }

  .lies .worn {
    background:
      var(--wear-front) 50% var(--worn) / 100% 300%,
      var(--linen) 0 0 / 48px;
  }

  .name {
    position: relative;
    z-index: 2;
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 0;
    padding-block: 7px;
    writing-mode: vertical-rl;
    line-height: 1.04;
    text-align: center;
  }

  .name > span {
    max-height: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .is-double > span {
    text-wrap: balance;
    white-space: normal;
  }

  .lies .name {
    min-width: 0;
    padding: 0 7px;
    writing-mode: horizontal-tb;
  }

  .lies .name > span {
    max-width: 100%;
  }

  .seats {
    position: relative;
    z-index: 2;
    flex: none;
    display: grid;
    justify-items: center;
    gap: 2px;
    margin-bottom: 9px;
    /* Not `font`: the minifier would put the width inside, where no browser takes it. */
    font-family: 'Archivo Variable', sans-serif;
    font-size: 10px;
    font-stretch: 85%;
    font-weight: 700;
    line-height: 1;
  }

  /* Five ways of printing a title, as different publishers would. */
  .print-0 {
    font-family: 'Archivo Variable', sans-serif;
    font-stretch: 78%;
    font-weight: 800;
  }

  .print-1 {
    font-family: 'Cinzel Variable', serif;
    font-weight: 700;
  }

  .print-2 .name {
    font-family: 'Big Shoulders Variable', sans-serif;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }

  .print-3 {
    font-family: 'Archivo Variable', sans-serif;
    font-stretch: 112%;
    font-weight: 600;
  }

  .print-4 {
    font-family: 'Familjen Grotesk Variable', sans-serif;
    font-weight: 700;
  }
</style>
