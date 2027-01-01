<script lang="ts">
  import type { LibraryEntry, LibrarySort } from '@gamebox/core';
  import { arrange, labelOf, type Box } from '../../../lib/bookcase.ts';
  import { playersLabel } from '../../../lib/labels.ts';
  import Front from './Front.svelte';
  import Spine from './Spine.svelte';

  const {
    entries,
    sort,
    onopen,
  }: { entries: readonly LibraryEntry[]; sort: LibrarySort; onopen: (entry: LibraryEntry) => void } = $props();

  /** What the two sides and the air beside the boxes take. */
  const SIDES_PX = 42;
  const FRONT_PX = 132;
  let width = $state(0);
  const room = $derived(width - SIDES_PX);
  const shelves = $derived(width === 0 ? [] : arrange(entries, room, () => FRONT_PX));
  const nameOf = ({ entry: { game, specs } }: Box) =>
    [game.title, playersLabel(specs.min_players, specs.max_players)].filter(Boolean).join(', ');
  /** Nobody piles up boxes with a ruler. */
  const offset = ({ seed }: Box) => `${Math.round((((seed * 31) % 1) - 0.5) * 9)}px`;
</script>

<div class="bookcase" bind:clientWidth={width}>
  <div class="cornice"></div>
  <ul>
    {#each shelves as shelf (shelf.key)}
      {const label = $derived(labelOf(shelf, sort))}
      <li class="shelf">
        <div class="bay">
          {#each shelf.units as unit, index (index)}
            {#if unit.kind === 'pile'}
              <div class="pile" style:width="{unit.width}px">
                {#each unit.boxes as box (box.entry.item.id)}
                  <button
                    type="button"
                    class="box"
                    aria-label={nameOf(box)}
                    style:width="{box.size.tall}px"
                    style:height="{box.size.thick}px"
                    style:--dx={offset(box)}
                    onclick={() => onopen(box.entry)}
                  >
                    <Spine {box} lies length={box.size.tall} thick={box.size.thick} />
                  </button>
                {/each}
              </div>
            {:else if unit.kind === 'front'}
              <button type="button" class="front" aria-label={nameOf(unit.box)} style:width="{unit.width}px" onclick={() => onopen(unit.box.entry)}>
                <Front box={unit.box} room={unit.width} />
              </button>
            {:else}
              <button
                type="button"
                class={['box', { 'is-leaning': unit.isLeaning }]}
                aria-label={nameOf(unit.box)}
                style:width="{unit.width}px"
                style:height="{unit.box.size.tall}px"
                style:margin-bottom="{Math.round(unit.box.seed * 3)}px"
                onclick={() => onopen(unit.box.entry)}
              >
                <Spine box={unit.box} length={unit.box.size.tall} thick={unit.width} />
              </button>
            {/if}
          {/each}
        </div>
        <div class="board">
          {#if label}<span class="plate">{label}</span>{/if}
        </div>
      </li>
    {/each}
  </ul>
  <div class="plinth"></div>
</div>

<style>
  .bookcase {
    position: relative;
    margin-inline: -1.25rem;
    /* Its sides shade what is inside, and not the wall. */
    overflow: clip;
    background: var(--wood-back) center top / 384px 512px;
    box-shadow: 0 18px 30px -12px rgb(0 0 0 / 0.5);
  }

  /* The two sides, in front of the back and behind nothing. */
  .bookcase::before,
  .bookcase::after {
    content: '';
    position: absolute;
    inset-block: 0;
    z-index: 2;
    width: 11px;
    background: var(--wood-back) 40px 0 / 384px 512px;
    pointer-events: none;
  }

  .bookcase::before {
    left: 0;
    box-shadow:
      inset -1px 0 0 rgb(255 255 255 / 0.16),
      inset -3px 0 3px rgb(0 0 0 / 0.25),
      5px 0 12px rgb(0 0 0 / 0.55);
  }

  .bookcase::after {
    right: 0;
    box-shadow:
      inset 1px 0 0 rgb(255 255 255 / 0.1),
      inset 3px 0 3px rgb(0 0 0 / 0.25),
      -5px 0 12px rgb(0 0 0 / 0.55);
  }

  .cornice,
  .board,
  .plinth {
    position: relative;
    z-index: 3;
    height: 20px;
    background:
      linear-gradient(rgb(255 255 255 / 0.3) 0, rgb(255 255 255 / 0.06) 2px, transparent 40%, rgb(0 0 0 / 0.32) 92%, rgb(0 0 0 / 0.6)),
      var(--wood-board) 0 0 / 800px 26px;
    box-shadow: 0 1px 0 rgb(0 0 0 / 0.5);
  }

  .shelf:nth-child(3n + 2) .board {
    background-position: 0 0, -310px -5px;
  }

  .shelf:nth-child(3n) .board {
    background-position: 0 0, -560px -2px;
  }

  .plinth {
    height: 34px;
  }

  /* Not `content-visibility`: laying out a whole shelf as it comes into sight drops frames. */
  .shelf {
    contain: layout paint style;
  }

  .bay {
    position: relative;
    display: flex;
    align-items: flex-end;
    gap: 2px;
    height: 184px;
    padding: 0 21px 7px;
    overflow: hidden;
    /* The back of the bay is the darkest place: the board above takes its light. */
    background:
      linear-gradient(
        90deg,
        color-mix(in srgb, var(--wall), black 10%) 11px,
        color-mix(in srgb, var(--wall), black 50%) 17px,
        transparent 17px calc(100% - 17px),
        color-mix(in srgb, var(--wall), black 50%) calc(100% - 17px),
        color-mix(in srgb, var(--wall), black 10%) calc(100% - 11px)
      ),
      radial-gradient(70% 62% at 50% 0, var(--lamp, transparent), transparent),
      linear-gradient(
        rgb(0 0 0 / calc(var(--dusk) + 0.32)) 0,
        rgb(0 0 0 / calc(var(--dusk) + 0.12)) 24%,
        rgb(0 0 0 / var(--dusk)) 62%,
        rgb(0 0 0 / calc(var(--dusk) + 0.22)) 93%,
        transparent 93%
      ),
      linear-gradient(transparent 93%, rgb(0 0 0 / 0.5) 93%, rgb(0 0 0 / 0.12) 100%),
      linear-gradient(transparent 93%, var(--wood-top) 93%);
  }

  /* What the board above shades, boxes too. */
  .bay::after {
    content: '';
    position: absolute;
    inset: 0;
    background:
      linear-gradient(rgb(0 0 0 / calc(var(--dusk) + 0.18)) 0, rgb(0 0 0 / calc(var(--dusk) * 0.6)) 14%, transparent 34%),
      radial-gradient(120% 90% at 50% 62%, transparent 58%, rgb(0 0 0 / 0.34) 100%);
    pointer-events: none;
  }

  button {
    position: relative;
    flex: none;
    cursor: pointer;
    transition: transform 200ms var(--ease-out);
  }

  .box {
    border-radius: 2px;
    box-shadow:
      2px 0 4px rgb(0 0 0 / 0.55),
      0 4px 4px -1px rgb(0 0 0 / 0.75);
  }

  /* It comes out of the shelf towards the hand. */
  button:active {
    transform: translate3d(var(--dx, 0), -5px, 0) scale(1.03);
    transition-duration: 90ms;
  }

  .is-leaning {
    margin-left: 17px;
    transform: rotate(-6.5deg);
    transform-origin: 0 100%;
  }

  .is-leaning:active {
    transform: translate3d(0, -5px, 0) rotate(-6.5deg);
  }

  .front {
    display: grid;
    place-items: end center;
  }

  .pile {
    display: flex;
    flex-direction: column-reverse;
    align-items: center;
  }

  .pile .box {
    transform: translateX(var(--dx));
  }

  .pile .box:active {
    transform: translate3d(calc(var(--dx) + 5px), 0, 0);
  }

  button:focus-visible {
    z-index: 1;
    outline: 3px solid #ffffff;
    outline-offset: -3px;
  }

  @media (hover: hover) {
    .box:hover,
    .front:hover {
      transform: translate3d(var(--dx, 0), -4px, 0);
    }

    .is-leaning:hover {
      transform: translate3d(0, -4px, 0) rotate(-6.5deg);
    }
  }

  /* Brass, screwed to the edge of the board. */
  .plate {
    position: absolute;
    top: 50%;
    left: 50%;
    min-width: 50px;
    padding: 1px 12px 0;
    transform: translate(-50%, -50%);
    border-radius: 1.5px;
    background:
      radial-gradient(circle at 5px 50%, #4a3510 0 1px, #e8cf91 1.1px 1.7px, transparent 1.8px),
      radial-gradient(circle at calc(100% - 5px) 50%, #4a3510 0 1px, #e8cf91 1.1px 1.7px, transparent 1.8px),
      linear-gradient(100deg, #8f7438 0, #b99c5c 24%, #a08344 50%, #c4a96b 72%, #86692f 100%);
    box-shadow:
      inset 0 0.5px 0 rgb(255 255 255 / 0.6),
      inset 0 -0.5px 0 rgb(0 0 0 / 0.4),
      0 1px 2px rgb(0 0 0 / 0.65);
    color: #1d1303;
    font-family: 'Archivo Variable', sans-serif;
    font-size: 10.5px;
    font-stretch: 92%;
    font-weight: 600;
    line-height: 1.2;
    text-align: center;
    text-shadow: 0 0.5px 0 rgb(255 255 255 / 0.4);
    white-space: nowrap;
  }

  @media (min-width: 768px) {
    .bookcase {
      margin-inline: 0;
    }
  }
</style>
