<script lang="ts">
  import Cover from '../../../lib/components/Cover.svelte';
  import { formatMinutes, playersLabel } from '../../../lib/labels.ts';
  import { picksOf } from '../../../lib/picks.ts';
  import type { FeatureProps } from './features.ts';

  const { entries, onopen }: FeatureProps = $props();

  const SHOWN = 15;
  const shown = $derived(picksOf(entries, SHOWN, Date.now()));

  /** The one in the middle when it opens, so that there is something at both sides. */
  function center(row: HTMLElement) {
    row.scrollLeft = (row.scrollWidth - row.clientWidth) / 2;
  }
</script>

{#if shown.length > 2}
  <section class="window" aria-label="En el escaparate">
    <ul {@attach center}>
      {#each shown as entry (entry.item.id)}
        {const minutes = $derived(entry.specs.duration_min)}
        <li>
          <button type="button" onclick={() => onopen(entry)}>
            <span class="glass"><Cover game={entry.game} /></span>
            <span class="name">{entry.game.title}</span>
            <span class="hint">{[playersLabel(entry.specs.min_players, entry.specs.max_players), minutes && formatMinutes(minutes)].filter(Boolean).join(', ')}</span>
          </button>
        </li>
      {/each}
    </ul>
  </section>
{/if}

<style>
  .window {
    margin: 0 -1.25rem 1.5rem;
  }

  ul {
    --wide: min(13rem, 52vw);
    display: flex;
    padding: 1rem calc(50% - var(--wide) / 2) 0.5rem;
    overflow-x: auto;
    scroll-snap-type: x mandatory;
    scrollbar-width: none;
  }

  li {
    flex: none;
    width: var(--wide);
    scroll-snap-align: center;
    position: relative;
  }

  button {
    display: grid;
    width: 100%;
    text-align: center;
    cursor: pointer;
  }

  .glass {
    --cover-ratio: 1;
    --radius: 6px;
    display: block;
    margin-bottom: 4.5rem;
    -webkit-box-reflect: below 2px linear-gradient(transparent 62%, rgb(0 0 0 / 0.34));
  }

  .name {
    font-size: 1.25rem;
    font-weight: 600;
    line-height: 1.15;
    letter-spacing: -0.02em;
  }

  /* It follows the finger by itself: nothing runs here while it moves. */
  @supports (animation-timeline: view(inline)) {
    li {
      animation: front linear both;
      animation-timeline: view(inline);
    }

    .glass {
      animation: pass linear both;
      animation-timeline: view(inline);
    }

    .name,
    .hint {
      animation: speak linear both;
      animation-timeline: view(inline);
    }
  }

  @keyframes pass {
    0% {
      opacity: 0.35;
      transform: perspective(700px) translate3d(-70%, 0, -170px) rotateY(-64deg);
    }

    38% {
      opacity: 0.8;
      transform: perspective(700px) translate3d(-18%, 0, -130px) rotateY(-56deg);
    }

    50% {
      opacity: 1;
      transform: perspective(700px) translate3d(0, 0, 0) rotateY(0deg);
    }

    62% {
      opacity: 0.8;
      transform: perspective(700px) translate3d(18%, 0, -130px) rotateY(56deg);
    }

    100% {
      opacity: 0.35;
      transform: perspective(700px) translate3d(70%, 0, -170px) rotateY(64deg);
    }
  }

  /* The nearest one covers the others. */
  @keyframes front {
    0%,
    100% {
      z-index: 0;
    }

    50% {
      z-index: 4;
    }
  }

  @keyframes speak {
    0%,
    42% {
      opacity: 0;
    }

    50% {
      opacity: 1;
    }

    58%,
    100% {
      opacity: 0;
    }
  }

  @media (min-width: 768px) {
    .window {
      margin-inline: 0;
    }
  }
</style>
