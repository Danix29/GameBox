<script lang="ts">
  import type { PushCategory, PushPrefs } from '@gamebox/core';
  import { Action } from '../../lib/action.svelte.ts';
  import Switch from '../../lib/components/Switch.svelte';
  import { options } from '../../lib/labels.ts';
  import { changePushPrefs, disablePush, enablePush, pushSupport, readPushPrefs } from '../../lib/push.ts';

  const CATEGORIES: Record<PushCategory, string> = {
    tinder: 'Salas de Tinder y matches',
    borrows: 'Préstamos',
    friends: 'Amistades y partidas en las que sales',
    achievements: 'Logros',
  };

  let support = $state(pushSupport());
  let prefs = $state.raw<PushPrefs | null>(null);
  let isReading = $state(true);
  const action = new Action();

  readPushPrefs().then(
    (stored) => {
      prefs = stored;
      isReading = false;
    },
    (error: unknown) => {
      console.warn('Push settings unavailable', error);
      isReading = false;
    },
  );

  const enable = () =>
    action.run(async () => {
      try {
        prefs = await enablePush();
      } finally {
        support = pushSupport();
      }
    });
  const disable = () =>
    action.run(async () => {
      await disablePush();
      prefs = null;
    });
  const change = (category: PushCategory, isOn: boolean) =>
    action.run(async () => {
      if (!prefs) return;
      const next = { ...prefs, [category]: isOn };
      await changePushPrefs(next);
      prefs = next;
    });
</script>

<section class="panel grid justify-items-start gap-4" aria-labelledby="push-title">
  <h2 id="push-title">Notificaciones Push</h2>
  {#if prefs}
    <p class="text-muted">Este dispositivo recibe avisos aunque GameBox esté cerrado. Elige cuáles:</p>
    <fieldset class="grid gap-1" disabled={action.busy}>
      <legend class="sr-only">Qué avisos recibir</legend>
      {#each options(CATEGORIES) as [category, label] (category)}
        <Switch {label} checked={prefs[category]} onchange={(isOn) => void change(category, isOn)} />
      {/each}
    </fieldset>
    <button type="button" class="btn btn-quiet" disabled={action.busy} onclick={disable}>
      Desactivar en este dispositivo
    </button>
  {:else if support === 'needs-install'}
    <p>En iPhone y iPad los avisos solo funcionan con GameBox en la pantalla de inicio:</p>
    <ol class="grid list-decimal gap-1 pl-5">
      <li>Abre GameBox en Safari y pulsa el botón Compartir.</li>
      <li>Elige «Añadir a pantalla de inicio».</li>
      <li>Abre GameBox desde el icono nuevo y vuelve aquí.</li>
    </ol>
  {:else if support === 'denied'}
    <p>
      Has bloqueado los avisos de GameBox en este navegador. Permítelos en los ajustes del sitio y
      recarga la página.
    </p>
  {:else if support === 'unsupported'}
    <p>Aquí no se pueden recibir notificaciones. Los avisos siguen en la campana.</p>
  {:else if support === 'not-configured'}
    <p>El servidor todavía no puede enviar notificaciones. Mientras tanto, los avisos están en la campana.</p>
  {:else}
    <p class="text-muted">
      Entérate de un match, un préstamo o una solicitud aunque GameBox esté cerrado.
    </p>
    <button type="button" class="btn" disabled={action.busy || isReading} onclick={enable}>
      Activar notificaciones Push
    </button>
  {/if}
  {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}
</section>
