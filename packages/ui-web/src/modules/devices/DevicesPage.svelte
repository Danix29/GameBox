<script lang="ts">
  import { runtime } from '../../lib/native/runtime.ts';
  import ShareApp from '../../lib/components/ShareApp.svelte';
  import WebDevices from './WebDevices.svelte';
</script>

<h1>Dispositivos</h1>

<div class="mt-6 grid max-w-3xl gap-6">
  {#if runtime === 'web'}
    <WebDevices />
  {:else}
    {#await import('./NativeDevices.svelte')}
      <p class="text-muted" role="status">Cargando…</p>
    {:then { default: NativeDevices }}
      <NativeDevices {runtime} />
    {:catch}
      <p role="alert">No se ha podido abrir esta sección. Cierra GameBox y ábrelo otra vez.</p>
    {/await}
  {/if}
  <ShareApp />
</div>
