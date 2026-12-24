<script module lang="ts">
  import { session } from '../../lib/session.svelte.ts';

  const load = () => import('./Recommender.svelte');
  // It comes at the same time as the profile, not after it.
  if (session.status !== 'signed-out') load().catch(() => undefined);
</script>

<script lang="ts">
  import EmptyState from '../../lib/components/EmptyState.svelte';
</script>

{#if session.status === 'signed-out'}
  <EmptyState
    title="Recomendador"
    icon="die"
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
  {#await load() then { default: Recommender }}
    {#key session.profile.id}<Recommender myId={session.profile.id} />{/key}
  {:catch}
    <p role="alert">No se ha podido abrir el recomendador. Recarga la página.</p>
  {/await}
{:else}
  <p class="text-muted" role="status">Abriendo tu biblioteca…</p>
{/if}
