<script lang="ts">
  import Home from './Home.svelte';
  import { parseView } from './view.ts';

  const { myId }: { myId: string } = $props();

  let hash = $state(location.hash);
  const view = $derived(parseView(hash));
</script>

<svelte:window onhashchange={() => (hash = location.hash)} />

{#snippet failed()}
  <p role="alert">No se ha podido abrir esta pantalla. Recarga la página.</p>
{/snippet}

<!-- Each screen brings its own code: the home needs neither gestures nor the live channel. -->
{#if view.name === 'new'}
  {#await import('./Setup.svelte') then { default: Setup }}
    {#key view.mode}<Setup {myId} mode={view.mode} />{/key}
  {:catch}{@render failed()}{/await}
{:else if view.name === 'room'}
  {#await import('./Room.svelte') then { default: Room }}
    {#key view.id}<Room id={view.id} {myId} />{/key}
  {:catch}{@render failed()}{/await}
{:else if view.name === 'local'}
  {#await import('./PassAndPlay.svelte') then { default: PassAndPlay }}
    <PassAndPlay {myId} />
  {:catch}{@render failed()}{/await}
{:else}
  <Home code={view.code} />
{/if}
