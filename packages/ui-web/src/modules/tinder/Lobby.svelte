<script lang="ts">
  import { Action } from '../../lib/action.svelte.ts';
  import CopyCode from '../../lib/components/CopyCode.svelte';
  import { share } from '../../lib/share.ts';
  import { describePatch } from './filters.ts';
  import type { OnlineRoom } from './room.svelte.ts';
  import { THRESHOLDS } from './setup.svelte.ts';
  import { inviteLink } from './view.ts';

  const { room, onedit }: { room: OnlineRoom; onedit: () => void } = $props();

  const action = new Action();
  let isQrOpen = $state(false);
  const view = $derived(room.view);
  const settings = $derived.by(() => {
    if (!view) return [];
    const { match_threshold_pct, vetoes_per_player, active_filters } = view.room;
    const majority =
      THRESHOLDS.find(([value]) => value === match_threshold_pct)?.[1] ?? `El ${match_threshold_pct} %`;
    return [
      `Para el match: ${majority.toLowerCase()}`,
      vetoes_per_player === 1 ? '1 veto por persona' : `${vetoes_per_player || 'Sin'} vetos por persona`,
      ...describePatch(active_filters),
    ];
  });
  const invite = (code: string) =>
    void share({ title: 'GameBox', text: '¿A qué jugamos? Entra y vota.', url: inviteLink(code) });
</script>

{#if view}
  <section class="panel grid gap-3" aria-labelledby="invite-title">
    <h2 id="invite-title">Invita con este código</h2>
    <CopyCode code={view.room.code} label="Copiar código" />
    <CopyCode code={inviteLink(view.room.code)} label="Copiar enlace" />
    <button type="button" class="btn justify-self-start" onclick={() => invite(view.room.code)}>Compartir</button>
    <!-- For whoever is at the same table. -->
    <details bind:open={isQrOpen}>
      <summary class="w-fit cursor-pointer py-2 font-semibold">Entrar con la cámara</summary>
      {#if isQrOpen}
        {#await import('../../lib/components/QrCode.svelte') then { default: QrCode }}
          <QrCode text={inviteLink(view.room.code)} label="Código QR para entrar en la sala" />
        {:catch}
          <p role="alert">No se ha podido abrir el código QR. Comprueba la conexión.</p>
        {/await}
      {/if}
    </details>
    {#if view.group_name}<p class="hint">Solo puede entrar gente de {view.group_name}.</p>{/if}
  </section>

  <section class="panel grid justify-items-start gap-3" aria-labelledby="rules-title">
    <h2 id="rules-title">Así jugáis</h2>
    <ul class="list-disc pl-5">
      {#each settings as line (line)}<li>{line}</li>{/each}
    </ul>
    {#if view.is_host}
      <button type="button" class="btn btn-quiet" onclick={onedit}>Cambiar</button>
    {/if}
  </section>

  <div class="grid justify-items-start gap-2">
    {#if view.is_host}
      <button
        type="button"
        class="btn text-xl"
        disabled={room.voters < 2 || action.busy}
        onclick={() => void action.run(room.start)}
      >
        {action.busy ? 'Preparando las cartas…' : 'Empezar a votar'}
      </button>
      {#if room.voters < 2}<p class="hint">Hace falta otra persona con cuenta.</p>{/if}
    {:else}
      <p role="status">Esperando a que {room.hostName} empiece.</p>
    {/if}
    {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}
  </div>
{/if}
