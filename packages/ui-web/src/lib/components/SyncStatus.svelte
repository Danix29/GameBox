<script lang="ts">
  import { librarySync } from '../library-sync.svelte.ts';
  import { library } from '../library.svelte.ts';

  const pending = $derived(
    library.pending === 1 ? 'Hay 1 cambio' : `Hay ${library.pending} cambios`,
  );
</script>

<div role="status" class="hint">
  {#if librarySync.status === 'offline'}
    <p>
      {library.pending > 0
        ? `Sin conexión. ${pending} en este dispositivo que se enviarán al volver.`
        : 'Sin conexión. Estás viendo la copia de este dispositivo.'}
    </p>
  {:else if librarySync.status === 'syncing' && library.pending > 0}
    <p>Guardando en tu cuenta…</p>
  {/if}
</div>
{#if librarySync.status === 'error'}
  <div class="flex flex-wrap items-center gap-3" role="alert">
    <p class="text-danger">No se ha podido sincronizar. {librarySync.error}</p>
    <button class="btn btn-quiet" onclick={() => librarySync.request()}>Volver a intentarlo</button>
  </div>
{/if}
{#if librarySync.rejected > 0}
  <div class="flex flex-wrap items-center gap-3" role="alert">
    <p class="text-danger">
      {librarySync.rejected === 1
        ? 'El servidor no ha aceptado un cambio y se ha deshecho.'
        : `El servidor no ha aceptado ${librarySync.rejected} cambios y se han deshecho.`}
      {librarySync.playProblem}
    </p>
    <button class="btn btn-quiet" onclick={() => librarySync.forgetRejected()}>Entendido</button>
  </div>
{/if}
