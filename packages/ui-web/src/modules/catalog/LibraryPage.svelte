<script lang="ts">
  import EmptyState from '../../lib/components/EmptyState.svelte';
  import { session } from '../../lib/session.svelte.ts';
</script>

{#if session.status === 'signed-out'}
  <EmptyState
    title="Biblioteca"
    icon="shelf"
    color="var(--red)"
    heading="Tu estantería te espera"
    body="Entra para guardar tus juegos de mesa y videojuegos, compartir la estantería de casa y ver qué tienen tus amigos."
  >
    <a class="btn" href="#/perfil">Entrar o crear cuenta</a>
  </EmptyState>
{:else if session.status === 'error'}
  <h1>Biblioteca</h1>
  <div class="panel mt-6 grid max-w-xl justify-items-start gap-4" role="alert">
    <p>{session.error}</p>
    <button class="btn" onclick={() => session.refresh()}>Volver a intentarlo</button>
  </div>
{:else if session.profile}
  {#await import('./LibraryShelves.svelte') then { default: LibraryShelves }}
    {#key session.profile.id}<LibraryShelves />{/key}
  {:catch}
    <p role="alert">No se ha podido abrir la biblioteca. Recarga la página.</p>
  {/await}
{:else}
  <p class="text-muted" role="status">Abriendo tu biblioteca…</p>
{/if}
