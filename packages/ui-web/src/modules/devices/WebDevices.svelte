<script lang="ts">
  import { RELEASES_URL } from '@gamebox/core';
  import { install } from '../../lib/install.svelte.ts';
  import { detectVisitor, latestDownloads } from '../../lib/downloads.ts';

  const visitor = detectVisitor(navigator);
  const looking = latestDownloads();
</script>

{#snippet file(url: string | null | undefined, name: string, isMain: boolean)}
  <!-- Without the exact file, the page of the release has them all. -->
  <a
    class={['btn', { 'btn-quiet': !isMain }]}
    href={url ?? `${RELEASES_URL}/latest`}
    target={url ? undefined : '_blank'}
    rel="noopener noreferrer"
  >
    Descargar para {name}
  </a>
{/snippet}

<section class="panel grid justify-items-start gap-4" aria-labelledby="web-title">
  <h2 id="web-title">Descarga GameBox</h2>
  {#await looking}
    <p class="text-muted" role="status">Buscando la última versión…</p>
  {:then downloads}
    {#if visitor === 'ios'}
      <p>
        En iPhone y iPad no hay que descargar nada: abre esta página en Safari, pulsa Compartir y elige
        «Añadir a pantalla de inicio».
      </p>
    {/if}
    <div class="flex flex-wrap gap-3">
      {#if visitor !== 'windows'}{@render file(downloads?.android, 'Android', visitor === 'android')}{/if}
      {@render file(downloads?.windows, 'Windows', visitor === 'windows')}
      {#if visitor === 'windows'}{@render file(downloads?.android, 'Android', false)}{/if}
    </div>
    {#if visitor === 'android'}
      <p>Abre el archivo al terminar. Android te pedirá permiso para instalar aplicaciones desde el navegador.</p>
    {:else if visitor === 'windows'}
      <p>Abre el archivo al terminar. Windows puede avisar de que no conoce el programa, porque no lleva firma de pago.</p>
    {/if}
    {#if downloads}
      <p class="hint">Es la versión {downloads.version}. Es gratis.</p>
    {:else}
      <p class="hint">Se abrirá GitHub: para Android, elige el archivo que acaba en .apk; para Windows, el que acaba en .exe.</p>
    {/if}
  {/await}
  <a class="btn btn-quiet" href="#/biblioteca">Usarlo en el navegador</a>
</section>

{#if install.isOffered}
  <section class="panel grid justify-items-start gap-4" aria-labelledby="install-title">
    <h2 id="install-title">Instala la web aquí</h2>
    <p>Se abre en su propia ventana, con su icono, y funciona sin conexión.</p>
    <button type="button" class="btn" onclick={() => void install.ask()}>Instalar la web</button>
  </section>
{/if}

<section class="panel grid justify-items-start gap-4" aria-labelledby="import-title">
  <h2 id="import-title">Tus juegos instalados</h2>
  <p>
    Un navegador no puede verlos: para encontrarlos solos hace falta la aplicación de Android o la de
    Windows. Desde aquí puedes traer tu cuenta de Steam, un archivo de Playnite o cualquier CSV con
    «Añadir juegos», en la biblioteca.
  </p>
</section>
