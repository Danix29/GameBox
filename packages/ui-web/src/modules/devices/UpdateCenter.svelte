<script lang="ts">
  import { RELEASES_URL } from '@gamebox/core';
  import { Action } from '../../lib/action.svelte.ts';
  import type { Runtime } from '../../lib/native/runtime.ts';
  import { APP_VERSION, updates } from '../../lib/native/updates.svelte.ts';

  const { runtime }: { runtime: Runtime } = $props();

  const checking = new Action();
  const installing = new Action();
  const decision = $derived(updates.decision);

  // Without connection there is nothing to say until someone asks.
  if (navigator.onLine) void checking.run(() => updates.check());
</script>

{#snippet releasePage(label: string)}
  <a class="btn justify-self-start" href="{RELEASES_URL}/latest" target="_blank" rel="noopener noreferrer">{label}</a>
{/snippet}

<section class="panel grid gap-4" aria-labelledby="updates-title">
  <h2 id="updates-title">Actualizaciones</h2>
  <p>Tienes GameBox {APP_VERSION} {runtime === 'android' ? 'para Android' : 'de escritorio'}.</p>

  <div class="grid gap-4" aria-live="polite">
    {#if checking.busy}
      <p class="text-muted">Buscando una versión nueva…</p>
    {:else if decision?.action === 'none'}
      <p class="font-semibold">Es la última versión.</p>
    {:else if decision?.action === 'invalid'}
      <p>La información de la última versión no es de fiar, así que no descargamos nada.</p>
    {:else if decision?.action === 'native_missing'}
      <p>GameBox {decision.version} necesita una aplicación de Android que todavía no está publicada.</p>
    {:else if decision?.action === 'installer'}
      <p class="font-semibold">Ya está GameBox {decision.version}.</p>
      <p>Descarga el instalador de GitHub y ábrelo. Tus datos se quedan como están.</p>
      {@render releasePage('Abrir la descarga')}
      <details>
        <summary class="cursor-pointer font-semibold">Comprobar el archivo</summary>
        <p class="hint mt-2">Su huella SHA-256 tiene que ser esta:</p>
        <code class="text-sm break-all">{decision.sha256}</code>
      </details>
    {:else if decision?.action === 'ota' || decision?.action === 'native'}
      <p class="font-semibold">Ya está GameBox {decision.version}.</p>
      <p>
        {decision.action === 'ota'
          ? 'Se descarga, se comprueba y GameBox se abre otra vez.'
          : 'Es una versión nueva de la aplicación. Al terminar la descarga, Android te preguntará si quieres instalarla.'}
      </p>
      <button
        type="button"
        class="btn justify-self-start"
        disabled={installing.busy}
        onclick={() => installing.run(() => updates.install())}
      >
        {installing.busy ? 'Actualizando…' : `Actualizar a ${decision.version}`}
      </button>
    {/if}
  </div>
  {#if updates.progress !== null}
    <progress class="w-full" max="100" value={updates.progress} aria-label="Descarga"></progress>
  {/if}
  {#if checking.error || installing.error}
    <p class="text-danger" role="alert">{installing.error || checking.error}</p>
  {/if}
  <button
    type="button"
    class="btn btn-quiet justify-self-start"
    disabled={checking.busy || installing.busy}
    onclick={() => checking.run(() => updates.check())}
  >
    Buscar actualizaciones
  </button>
</section>
