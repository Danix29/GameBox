<script module lang="ts">
  import { session } from '../../lib/session.svelte.ts';

  const load = () => import('./Tinder.svelte');
  // It comes at the same time as the profile, not after it.
  if (session.status !== 'signed-out') load().catch(() => undefined);
</script>

<script lang="ts">
  import EmptyState from '../../lib/components/EmptyState.svelte';
</script>

{#if session.status === 'signed-out'}
  <EmptyState
    title="Tinder"
    icon="cards"
    heading="Votad y jugad a lo que queráis todos"
    body="Cada persona desliza las cartas de vuestros juegos y GameBox avisa cuando coincidís. Entra para usar tu biblioteca. Si te han pasado un enlace, ábrelo otra vez después de entrar."
  >
    <a class="btn" href="#/perfil">Entrar o crear cuenta</a>
  </EmptyState>
{:else if session.status === 'error'}
  <h1>Tinder</h1>
  <div class="panel mt-6 grid max-w-xl justify-items-start gap-4" role="alert">
    <p>{session.error}</p>
    <button class="btn" onclick={() => session.refresh()}>Volver a intentarlo</button>
  </div>
{:else if session.profile}
  {#await load() then { default: Tinder }}
    {#key session.profile.id}<Tinder myId={session.profile.id} />{/key}
  {:catch}
    <p role="alert">No se ha podido abrir Tinder. Recarga la página.</p>
  {/await}
{:else}
  <p class="text-muted" role="status">Abriendo tu biblioteca…</p>
{/if}
