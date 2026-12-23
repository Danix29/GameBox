<script lang="ts">
  import { youtubeEmbedUrl } from '@gamebox/core/music';
  import { untrack } from 'svelte';
  import { YOUTUBE_STATE, YoutubeRemote } from './youtube-remote.ts';

  const {
    videoId,
    onended,
    onbroken,
    onchange,
  }: {
    videoId: string;
    onended: () => void;
    /** It was removed, or its owner does not let it be played outside of YouTube. */
    onbroken: () => void;
    onchange: (state: { isReady: boolean; isPlaying: boolean }) => void;
  } = $props();

  let frame = $state<HTMLIFrameElement>();
  // The next songs are asked to the same player: a new one may refuse to start by itself.
  let source = $state(untrack(() => youtubeEmbedUrl(videoId, location.origin)));
  let asked = untrack(() => videoId);

  const remote = new YoutubeRemote(() => frame?.contentWindow ?? null, {
    onready: () => onchange({ isReady: true, isPlaying: false }),
    onstate: (state) => {
      onchange({ isReady: true, isPlaying: state === YOUTUBE_STATE.playing || state === YOUTUBE_STATE.buffering });
      if (state === YOUTUBE_STATE.ended) onended();
    },
    onerror: () => onbroken(),
  });

  $effect(() => {
    if (videoId === asked) return;
    asked = videoId;
    if (remote.isReady) {
      remote.command('loadVideoById', videoId);
    } else {
      source = youtubeEmbedUrl(videoId, location.origin);
    }
  });
  $effect(() => () => {
    remote.stop();
    onchange({ isReady: false, isPlaying: false });
  });

  export const play = () => remote.command('playVideo');
  export const pause = () => remote.command('pauseVideo');
</script>

<svelte:window onmessage={(event) => remote.receive(event)} />

<!-- YouTube needs to know which page asks, and nothing else about it. -->
<iframe
  bind:this={frame}
  src={source}
  title="Reproductor de YouTube"
  width="200"
  height="200"
  allow="autoplay; encrypted-media; picture-in-picture"
  referrerpolicy="strict-origin-when-cross-origin"
  onload={() => remote.greet()}
></iframe>

<style>
  /* YouTube asks for 200 by 200 at least, with nothing on top. */
  iframe {
    display: block;
    width: 200px;
    height: 200px;
    border: 0;
    background: #000000;
  }
</style>
