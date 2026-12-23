<script lang="ts">
  import { spotifyEmbedUrl, trackUrl } from '@gamebox/core/music';
  import Icon from '../components/Icon.svelte';
  import { placeDock } from './dock.ts';
  import { player } from './player.svelte.ts';
  import YoutubeFrame from './YoutubeFrame.svelte';

  let isReady = $state(false);
  let isPlaying = $state(false);
  let isListOpen = $state(false);
  let isFolded = $state(false);
  /** In a row. When it reaches the whole list, nothing here can sound. */
  let broken = $state(0);
  let height = $state(0);
  let youtube = $state<YoutubeFrame>();

  const { track, tracks } = $derived(player);
  const isSpotify = $derived(track === null || track.provider === 'spotify');
  const spotifySource = $derived(
    track?.provider === 'spotify' ? trackUrl(track) : track === null ? player.spotifyUrl : null,
  );
  const isAllBroken = $derived(tracks.length > 0 && broken >= tracks.length);

  // The page leaves room for it at the end, so that it never covers the last button.
  $effect(() => {
    document.documentElement.style.setProperty('--dock', `${height}px`);
  });
  $effect(() => () => document.documentElement.style.removeProperty('--dock'));

  function toggle() {
    if (isPlaying) youtube?.pause();
    else {
      isFolded = false;
      youtube?.play();
    }
  }
  /** YouTube does not allow music without its video, so folding it pauses. */
  function fold() {
    isFolded = !isFolded;
    isListOpen = false;
    if (isFolded) youtube?.pause();
    else youtube?.play();
  }
  function skip(step: 1 | -1) {
    broken = 0;
    isFolded = false;
    player.skip(step);
  }
  function next() {
    // With a single song there is no change to react to.
    if (tracks.length > 1) player.skip(1);
    else youtube?.play();
  }
  function skipBroken() {
    broken += 1;
    if (!isAllBroken) player.skip(1);
  }
</script>

<section class={['dock', { 'is-spotify': isSpotify }]} aria-label="Música" bind:offsetHeight={height} {@attach placeDock}>
  {#if isListOpen}
    <ol class="queue">
      {#each tracks as song, index (index)}
        <li>
          <button
            type="button"
            aria-current={index === player.index ? 'true' : undefined}
            onclick={() => {
              broken = 0;
              isFolded = false;
              player.index = index;
            }}
          >
            {song.title}
          </button>
        </li>
      {/each}
    </ol>
  {/if}

  <div class="deck">
    {#if spotifySource}
      <iframe
        class="spotify"
        src={spotifyEmbedUrl(spotifySource)}
        title="Reproductor de Spotify"
        height="152"
        allow="autoplay; clipboard-write; encrypted-media; picture-in-picture"
        referrerpolicy="strict-origin-when-cross-origin"
      ></iframe>
    {:else if track}
      <div class={{ 'is-folded': isFolded }}>
        <YoutubeFrame
          bind:this={youtube}
          videoId={track.external_id}
          onended={next}
          onbroken={skipBroken}
          onchange={(state) => {
            ({ isReady, isPlaying } = state);
            if (isPlaying) broken = 0;
          }}
        />
      </div>
    {/if}

    <div class="side">
      <div class="min-w-0" aria-live="polite">
        {#if isAllBroken}
          <p class="title">Ninguna de estas canciones se deja reproducir aquí.</p>
        {:else}
          <p class="title">{track?.title ?? 'Lista de Spotify'}</p>
        {/if}
        <p class="hint truncate">{player.game?.title}</p>
      </div>
      <div class="buttons">
        {#if tracks.length > 1}
          <button type="button" aria-label="Anterior" onclick={() => skip(-1)}><Icon name="previous" size={20} /></button>
        {/if}
        {#if !isSpotify && isReady}
          <button type="button" aria-label={isPlaying ? 'Pausar' : 'Reproducir'} onclick={toggle}>
            <Icon name={isPlaying ? 'pause' : 'play'} />
          </button>
        {/if}
        {#if tracks.length > 1}
          <button type="button" aria-label="Siguiente" onclick={() => skip(1)}><Icon name="next" size={20} /></button>
          <button
            type="button"
            aria-label="Lista de canciones"
            aria-expanded={isListOpen}
            onclick={() => (isListOpen = !isListOpen)}
          >
            <Icon name="list" size={20} />
          </button>
        {/if}
        {#if !isSpotify}
          <button type="button" aria-label={isFolded ? 'Abrir el vídeo' : 'Pausar y recoger'} onclick={fold}>
            <Icon name={isFolded ? 'up' : 'down'} size={20} />
          </button>
        {/if}
        <button type="button" aria-label="Quitar la música" onclick={() => player.close()}><Icon name="close" size={20} /></button>
      </div>
    </div>
  </div>
</section>

<style>
  /* On a phone it sits on the menu, which stays free. */
  .dock {
    position: fixed;
    inset: auto 0 calc(3.875rem + 1px + env(safe-area-inset-bottom));
    z-index: 9;
    border-top: 1px solid var(--line);
    background: var(--ground);
    transition:
      transform 240ms var(--ease-out),
      opacity 200ms var(--ease-out);
  }

  /* A dialog covers the menu. */
  :global(dialog) > .dock {
    bottom: 0;
    padding-bottom: env(safe-area-inset-bottom);
  }

  @starting-style {
    .dock {
      opacity: 0;
      transform: translateY(2rem);
    }
  }

  .deck {
    display: flex;
  }

  .is-folded {
    display: none;
  }

  .side {
    display: grid;
    flex: 1;
    align-content: space-between;
    gap: 0.5rem;
    min-width: 0;
    padding: 0.5rem;
  }

  .title {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    font-weight: 600;
    line-height: 1.2;
    overflow-wrap: anywhere;
  }

  /* Two rows of three beside the video, one row when it is folded. */
  .buttons {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
  }

  .is-folded + .side .buttons,
  .is-spotify .buttons {
    grid-template-columns: repeat(auto-fit, minmax(2.75rem, 1fr));
  }

  .buttons button {
    display: grid;
    place-items: center;
    height: 2.75rem;
    cursor: pointer;
    transition: transform 160ms var(--ease-out);
  }

  .buttons button:active {
    transform: scale(0.92);
  }

  .queue {
    max-height: min(14rem, 30dvh);
    overflow-y: auto;
    overscroll-behavior: contain;
    border-bottom: 1px solid var(--line);
  }

  .queue button {
    width: 100%;
    min-height: 2.75rem;
    padding: 0.375rem 0.875rem;
    text-align: left;
    overflow-wrap: anywhere;
    cursor: pointer;
  }

  .queue [aria-current] {
    background: var(--soft);
    color: var(--on-soft);
    font-weight: 600;
  }

  .is-spotify .deck {
    display: grid;
  }

  .spotify {
    display: block;
    width: 100%;
    height: 152px;
    border: 0;
  }

  @media (min-width: 768px) {
    .dock,
    :global(dialog) > .dock {
      right: 1.5rem;
      bottom: 1.5rem;
      left: auto;
      width: 26rem;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      overflow: hidden;
    }
  }
</style>
