<script lang="ts">
  import type { LibraryEntry } from '@gamebox/core';
  import { boxOf, inkOf } from '../../../lib/bookcase.ts';
  import { manualCoverUrl } from '../../../lib/manual-covers.ts';
  import { CALM, isReduced, springHome, Tracker, type Motion } from '../../../lib/spring.ts';
  import Spine from './Spine.svelte';

  const { entry }: { entry: LibraryEntry } = $props();

  const FRONT_PX = 196;
  /** Where it rests: the front and a good part of its side. */
  const REST_DEG = 34;
  const SIDE_DEG = 86;
  const DEG_PER_PX = 0.55;
  const CASE_RATIO = 0.72;

  const box = $derived(boxOf(entry));
  const { game } = $derived(entry);
  let isBroken = $state(false);
  /** Of the picture, known when it arrives. */
  let pictureRatio = $state(0);
  const ratio = $derived(pictureRatio || (box.size.kind === 'case' ? CASE_RATIO : 1));
  const height = $derived(Math.round(ratio >= 1 ? FRONT_PX / ratio : FRONT_PX));
  const width = $derived(Math.round(ratio >= 1 ? FRONT_PX : FRONT_PX * ratio));
  const depth = $derived(box.size.kind === 'small' ? 30 : box.size.kind === 'case' ? 22 : Math.round(box.size.thick * 1.25));
  const crossorigin = $derived(game.cover_url?.includes('geekdo-images') ? undefined : ('anonymous' as const));

  let stage: HTMLElement;
  let solid: HTMLElement;
  let shade: HTMLElement;
  let angle = REST_DEG;
  let motion: Motion | null = null;
  let grip: { id: number; startX: number; from: number; tracker: Tracker } | null = null;

  const pose = (degrees: number) => `translateZ(${(-depth / 2).toFixed(1)}px) rotateY(${degrees.toFixed(2)}deg)`;
  /** Written by hand: a turn must not draw the component again on each frame. */
  function turn(degrees: number) {
    angle = degrees;
    solid.style.transform = pose(degrees);
    // The more the front looks away, the less light it gets.
    shade.style.opacity = String(Math.min(0.62, Math.max(0, (Math.abs(degrees) / 90) * 0.62)));
  }

  /** It was on its side on the shelf: it turns its face to whoever takes it. */
  $effect(() => {
    if (isReduced()) {
      turn(REST_DEG);
      return;
    }
    const opening = solid.animate([{ transform: pose(SIDE_DEG) }, { transform: pose(REST_DEG) }], {
      duration: 620,
      easing: 'cubic-bezier(0.22, 1, 0.3, 1)',
    });
    turn(REST_DEG);
    return () => opening.cancel();
  });

  function hold(event: PointerEvent) {
    if (event.button !== 0 || grip) return;
    // Caught halfway, it goes on from there.
    turn(angle + (motion?.stop().x ?? 0));
    motion = null;
    grip = { id: event.pointerId, startX: event.clientX, from: angle, tracker: new Tracker(event) };
  }

  function move(event: PointerEvent) {
    if (grip?.id !== event.pointerId) return;
    if (!stage.hasPointerCapture(event.pointerId)) {
      if (Math.abs(event.clientX - grip.startX) < 5) return;
      stage.setPointerCapture(event.pointerId);
    }
    grip.tracker.add(event);
    const wanted = grip.from + (event.clientX - grip.startX) * DEG_PER_PX;
    // Its back is not printed: it resists before showing it.
    const over = Math.max(0, Math.abs(wanted) - SIDE_DEG);
    turn(Math.sign(wanted) * (Math.min(Math.abs(wanted), SIDE_DEG) + over * 0.15));
  }

  function drop(event: PointerEvent) {
    if (grip?.id !== event.pointerId) return;
    const speed = grip.tracker.release(event).x * DEG_PER_PX;
    grip = null;
    const target = Math.sign(angle || 1) * REST_DEG;
    motion = springHome(solid, { x: angle - target, y: 0 }, { x: speed, y: 0 }, CALM, ({ x }) => pose(target + x));
    turn(target);
  }
</script>

{#snippet picture(src: string)}
  <img
    {src}
    {crossorigin}
    alt=""
    decoding="async"
    draggable="false"
    referrerpolicy="no-referrer"
    onload={({ currentTarget }) => {
      const { naturalWidth: w, naturalHeight: h } = currentTarget as HTMLImageElement;
      if (w > 0 && h > 0) pictureRatio = w / h;
    }}
    onerror={() => (isBroken = true)}
  />
{/snippet}

<!-- Turning it is only for the pleasure of it: what it says is written below. -->
<div
  bind:this={stage}
  class="stage"
  aria-hidden="true"
  onpointerdown={hold}
  onpointermove={move}
  onpointerup={drop}
  onpointercancel={drop}
>
  <div class="solid" bind:this={solid} style:--w="{width}px" style:--h="{height}px" style:--d="{depth}px" style:--ink={inkOf(box)}>
    <div class="face front">
      {#if game.cover_url && !isBroken}
        {#if game.cover_url.startsWith('manual-covers/')}
          {#await manualCoverUrl(game.cover_url) then src}{@render picture(src)}{:catch}{/await}
        {:else}{@render picture(game.cover_url)}{/if}
      {:else}
        <span class="lettering">{game.title}</span>
      {/if}
      {#if box.size.kind !== 'case'}<span class="worn"></span>{/if}
      <span class="shade" bind:this={shade}></span>
    </div>
    <div class="face left"><Spine {box} length={height} thick={depth} /></div>
    <div class="face right"><Spine {box} length={height} thick={depth} /></div>
    <div class="face top"></div>
    <div class="face under"></div>
  </div>
</div>

<style>
  .stage {
    position: relative;
    display: grid;
    place-items: end center;
    height: 268px;
    margin: -0.25rem -1.25rem 0;
    padding-bottom: 46px;
    overflow: hidden;
    perspective: 820px;
    perspective-origin: 50% 34%;
    background:
      radial-gradient(70% 70% at 50% 0, var(--lamp, rgb(255 255 255 / 0.18)), transparent),
      linear-gradient(transparent calc(100% - 56px), rgb(0 0 0 / 0.55) calc(100% - 56px), rgb(0 0 0 / 0.05) calc(100% - 20px), transparent calc(100% - 20px)),
      linear-gradient(transparent calc(100% - 20px), rgb(255 255 255 / 0.28) calc(100% - 20px), transparent calc(100% - 18px), transparent calc(100% - 12px), rgb(0 0 0 / 0.5)),
      var(--wood-board) 0 100% / 800px 20px no-repeat,
      linear-gradient(transparent calc(100% - 56px), var(--wood-top) calc(100% - 56px)),
      linear-gradient(rgb(0 0 0 / calc(var(--dusk) + 0.3)), rgb(0 0 0 / var(--dusk)) 50%, rgb(0 0 0 / calc(var(--dusk) + 0.2))),
      var(--wood-back) center / 384px 512px;
    cursor: grab;
    touch-action: pan-y;
    user-select: none;
  }

  .stage:active {
    cursor: grabbing;
  }

  .solid {
    position: relative;
    width: var(--w);
    height: var(--h);
    transform: translateZ(calc(var(--d) / -2)) rotateY(34deg);
    transform-style: preserve-3d;
  }

  /* What it takes from the board: the shadow turns with the box. */
  .solid::after {
    content: '';
    position: absolute;
    bottom: 0;
    left: -14px;
    width: calc(var(--w) + 28px);
    height: calc(var(--d) + 44px);
    transform: rotateX(90deg) translateY(calc((var(--d) + 44px) / 2)) translateZ(-1px);
    transform-origin: 50% 100%;
    background: radial-gradient(closest-side, rgb(0 0 0 / 0.85) 40%, transparent);
  }

  .face {
    position: absolute;
    overflow: hidden;
    border-radius: 2px;
    backface-visibility: hidden;
  }

  .front {
    inset: 0;
    display: grid;
    place-items: center;
    transform: translateZ(calc(var(--d) / 2));
    background: var(--ink);
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.2);
    color: #ffffff;
  }

  .front::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(112deg, rgb(255 255 255 / 0.26), transparent 30%, transparent 70%, rgb(0 0 0 / 0.2));
  }

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    color: transparent;
  }

  .worn {
    position: absolute;
    inset: 0;
    background:
      var(--wear-front) 0 0 / 100% 100%,
      var(--linen) 0 0 / 48px;
  }

  .shade {
    position: absolute;
    inset: 0;
    background: #000000;
    opacity: 0.23;
  }

  .lettering {
    padding: 1rem;
    font-family: 'Cinzel Variable', serif;
    font-size: 1.5rem;
    font-weight: 700;
    line-height: 1.1;
    text-align: center;
    overflow-wrap: anywhere;
  }

  .left,
  .right {
    left: calc(50% - var(--d) / 2);
    width: var(--d);
    height: 100%;
  }

  .left {
    transform: rotateY(-90deg) translateZ(calc(var(--w) / 2));
  }

  .right {
    transform: rotateY(90deg) translateZ(calc(var(--w) / 2));
  }

  .top,
  .under {
    top: calc(50% - var(--d) / 2);
    width: 100%;
    height: var(--d);
    background: #2b2622;
  }

  .top {
    transform: rotateX(90deg) translateZ(calc(var(--h) / 2));
  }

  .under {
    transform: rotateX(-90deg) translateZ(calc(var(--h) / 2));
  }

  @media (min-width: 640px) {
    .stage {
      margin-inline: -1.75rem;
    }
  }
</style>
