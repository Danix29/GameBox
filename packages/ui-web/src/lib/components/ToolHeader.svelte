<script lang="ts">
  import type { Snippet } from 'svelte';
  import MusicButton from '../music/MusicButton.svelte';
  import { player, type MusicGame } from '../music/player.svelte.ts';
  import { toolboxHash, type Area } from '../toolbox-view.ts';
  import { runtime } from '../native/runtime.ts';
  import Icon from './Icon.svelte';

  const {
    title,
    area,
    game = null,
    children,
  }: {
    title: string;
    area: Area;
    /** The one of this page. The table tools serve whichever was chosen last. */
    game?: MusicGame | null;
    children?: Snippet;
  } = $props();

  // The name of the tab, and of the place in the history of the browser.
  $effect(() => {
    const before = document.title;
    document.title = `${title} | GameBox`;
    return () => {
      if (document.title === `${title} | GameBox`) document.title = before;
    };
  });

  /** A phone app already fills the screen, and an iPhone does not let a page do it. */
  const canFill = document.fullscreenEnabled && runtime === 'web';
  let isFull = $state(document.fullscreenElement !== null);
  const fill = () =>
    void (isFull ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch((error: unknown) =>
      console.warn('No full screen here', error),
    );

  const musicGame = $derived(game ?? (area === 'mesa' ? player.table : null));
</script>

<svelte:document onfullscreenchange={() => (isFull = document.fullscreenElement !== null)} />

<header class="mb-5 flex flex-wrap items-center gap-3">
  <a class="btn btn-quiet px-3" href={toolboxHash({ name: 'menu', area, code: '' })} aria-label="Volver a Utilitarios">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M14.500 3.500l3.500 3.500-5 5 5 5-3.500 3.500L6 12z" />
    </svg>
  </a>
  <h1 class="min-w-0 flex-1 basis-36 text-[2rem] break-words">{title}</h1>
  {@render children?.()}
  {#if canFill}
    <button type="button" class="btn btn-quiet px-3" aria-pressed={isFull} aria-label="Pantalla completa" onclick={fill}>
      <Icon name={isFull ? 'shrink' : 'expand'} size={18} />
    </button>
  {/if}
  {#if musicGame}<MusicButton game={musicGame} isShort />{/if}
</header>
