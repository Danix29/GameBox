<script module lang="ts">
  import { session } from '../../lib/session.svelte.ts';

  const load = () => import('./Stats.svelte');
  // It comes at the same time as the profile, not after it.
  if (session.status !== 'signed-out') load().catch(() => undefined);
</script>

<script lang="ts">
  import EmptyState from '../../lib/components/EmptyState.svelte';
</script>

{#if session.status === 'signed-out'}
  <EmptyState
    title="Partidas"
    icon="trophy"
    heading="Lo que habéis jugado, apuntado"
    body="Guarda quién jugó, cuánto durasteis y si os gustó. GameBox lo usa para recomendaros mejor, llevar la cuenta de quién gana y repartir logros. Entra para empezar."
  >
    <a class="btn" href="#/perfil">Entrar o crear cuenta</a>
  </EmptyState>
{:else if session.status === 'error'}
  <h1>Partidas</h1>
  <div class="panel mt-6 grid max-w-xl justify-items-start gap-4" role="alert">
    <p>{session.error}</p>
    <button class="btn" onclick={() => session.refresh()}>Volver a intentarlo</button>
  </div>
{:else if session.profile}
  {#await load() then { default: Stats }}
    {#key session.profile.id}<Stats myId={session.profile.id} />{/key}
  {:catch}
    <p role="alert">No se han podido abrir las partidas. Recarga la página.</p>
  {/await}
{:else}
  <p class="text-muted" role="status">Abriendo tus partidas…</p>
{/if}
