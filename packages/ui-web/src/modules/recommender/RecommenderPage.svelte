<script lang="ts">
  import EmptyState from '../../lib/components/EmptyState.svelte';
  import { session } from '../../lib/session.svelte.ts';
</script>

{#if session.status === 'signed-out'}
  <EmptyState
    title="Recomendador"
    icon="die"
    color="var(--yellow)"
    ink="#1b1f4b"
    heading="¿A qué jugamos hoy?"
    body="Di cuántos sois, cuánto tiempo tenéis y qué os apetece. GameBox elige entre los juegos que ya tenéis y te cuenta por qué. Entra para usar tu biblioteca."
  >
    <a class="btn" href="#/perfil">Entrar o crear cuenta</a>
  </EmptyState>
{:else if session.status === 'error'}
  <h1>Recomendador</h1>
  <div class="panel mt-6 grid max-w-xl justify-items-start gap-4" role="alert">
    <p>{session.error}</p>
    <button class="btn" onclick={() => session.refresh()}>Volver a intentarlo</button>
  </div>
{:else if session.profile}
  {#await import('./Recommender.svelte') then { default: Recommender }}
    {#key session.profile.id}<Recommender myId={session.profile.id} />{/key}
  {:catch}
    <p role="alert">No se ha podido abrir el recomendador. Recarga la página.</p>
  {/await}
{:else}
  <p class="text-muted" role="status">Abriendo tu biblioteca…</p>
{/if}
