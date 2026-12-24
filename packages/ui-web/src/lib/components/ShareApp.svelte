<script lang="ts">
  import { share } from '../share.ts';
  import { DOWNLOAD_PAGE } from '../web-link.ts';
  import { keepAwake } from '../wake-lock.ts';
  import LoadFailed from './LoadFailed.svelte';
  import Modal from './Modal.svelte';

  let isOpen = $state(false);

  $effect(() => (isOpen ? keepAwake() : undefined));

  const send = () =>
    void share({ title: 'GameBox', text: 'Descárgate GameBox y decidimos a qué jugar.', url: DOWNLOAD_PAGE });
</script>

<section class="panel grid justify-items-start gap-4" aria-labelledby="share-app-title">
  <h2 id="share-app-title">Pasa GameBox a tus amigos</h2>
  <p>Enséñales el código y que lo escaneen con la cámara. Les lleva a la descarga para su móvil u ordenador.</p>
  <div class="flex flex-wrap gap-3">
    <button type="button" class="btn" aria-haspopup="dialog" onclick={() => (isOpen = true)}>Enseñar el QR</button>
    <button type="button" class="btn btn-quiet" onclick={send}>Enviar enlace</button>
  </div>
</section>

{#if isOpen}
  {#await import('./QrCode.svelte') then { default: QrCode }}
    <Modal title="Descarga GameBox" onclose={() => (isOpen = false)}>
      <div class="grid gap-4 text-center">
        <QrCode text={DOWNLOAD_PAGE} label="Código QR para descargar GameBox" />
        <p>Abre la cámara del móvil y apunta al código.</p>
        <p class="hint break-all select-all">{DOWNLOAD_PAGE}</p>
      </div>
    </Modal>
  {:catch}
    <LoadFailed onclose={() => (isOpen = false)} />
  {/await}
{/if}
