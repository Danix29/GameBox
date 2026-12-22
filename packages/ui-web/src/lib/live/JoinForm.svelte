<script lang="ts">
  import { Action } from '../action.svelte.ts';
  import { session } from '../session.svelte.ts';
  import { roomHash } from '../toolbox-view.ts';
  import { getLiveTable, joinLiveTable } from './api.ts';

  const { code: invited = '' }: { code?: string } = $props();

  // svelte-ignore state_referenced_locally
  let code = $state(invited);
  const action = new Action();

  function join(event: SubmitEvent) {
    event.preventDefault();
    void action.run(async () => {
      const id = await joinLiveTable(code);
      const { room } = await getLiveTable(id);
      location.hash = roomHash(room.game, id);
    });
  }
</script>

{#if session.profile}
  <form class="grid gap-3" onsubmit={join}>
    <label class="field">
      Código de la sala
      <input
        class="input font-display text-xl tracking-widest uppercase"
        bind:value={code}
        maxlength="10"
        autocomplete="off"
        autocapitalize="characters"
        spellcheck="false"
        required
      />
    </label>
    {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}
    <button class="btn justify-self-start" disabled={action.busy}>Entrar en la sala</button>
  </form>
{:else if session.status === 'loading'}
  <p class="text-muted" role="status">Abriendo tu cuenta…</p>
{:else}
  <div class="grid justify-items-start gap-3">
    <p>Para jugar con varios móviles, cada persona entra con su cuenta. Con un solo móvil no hace falta.</p>
    <a class="btn" href="#/perfil">Entrar o crear cuenta</a>
  </div>
{/if}
