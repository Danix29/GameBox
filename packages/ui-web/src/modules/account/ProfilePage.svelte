<script lang="ts">
  import {
    BIRTH_YEAR_MAX,
    BIRTH_YEAR_MIN,
    DISPLAY_NAME_MAX,
    type Visibility,
  } from '@gamebox/core/constants';
  import { formatDate } from '../../lib/formats.ts';
  import { Action } from '../../lib/action.svelte.ts';
  import * as api from '../../lib/api.ts';
  import ShareApp from '../../lib/components/ShareApp.svelte';
  import ConfirmDialog from '../../lib/components/ConfirmDialog.svelte';
  import { downloadJson } from '../../lib/download.ts';
  import { install } from '../../lib/install.svelte.ts';
  import { librarySync } from '../../lib/library-sync.svelte.ts';
  import { runtime } from '../../lib/native/runtime.ts';
  import { isUnderAge } from '../../lib/players.ts';
  import { session } from '../../lib/session.svelte.ts';
  import PreferencesPanel from './PreferencesPanel.svelte';
  import PushPanel from './PushPanel.svelte';

  const PRIVACY: readonly { value: Visibility; label: string }[] = [
    { value: 'friends', label: 'Mis amigos' },
    { value: 'group', label: 'La gente de mis grupos' },
    { value: 'private', label: 'Nadie' },
  ];

  const profile = $derived(session.profile);
  /** The database refuses the change too. */
  const isBirthYearLocked = $derived(isUnderAge(profile) && !profile?.is_admin);
  const hasProvisionalName = $derived(/^user_[0-9a-f]{12}$/.test(profile?.username ?? ''));

  const initial = session.profile;
  let displayName = $state(initial?.display_name ?? '');
  let username = $state(initial?.username ?? '');
  /** Follows the server: saving an old copy from this device could lock an adult out. */
  const savedBirthYear = $derived(profile?.birth_year ?? null);
  let birthYear = $derived(savedBirthYear);
  let experience = $state(initial?.experience_level ?? 3);
  let privacy = $state<Visibility>(initial?.privacy_default ?? 'friends');

  const saving = new Action();
  const account = new Action();
  let saved = $state(false);
  const isDirty = $derived(
    displayName !== profile?.display_name || username !== profile.username || birthYear !== savedBirthYear ||
      experience !== profile.experience_level || privacy !== profile.privacy_default,
  );
  const LEVELS = ['Estoy empezando', 'Juego de vez en cuando', 'Juego a menudo', 'Juego a cosas difíciles', 'Me atrevo con todo'];
  let confirmingDelete = $state(false);
  let pendingChanges = $state(0);

  async function save(event: SubmitEvent) {
    event.preventDefault();
    saved = false;
    saved = await saving.run(async () => {
      await session.saveProfile({
        display_name: api.checkDisplayName(displayName),
        username: api.checkUsername(username),
        ...(isBirthYearLocked ? {} : { birth_year: birthYear }),
        experience_level: experience,
        privacy_default: privacy,
      });
      username = session.profile?.username ?? username;
    });
  }

  /** Signing out empties this device, so unsent changes need a second thought. */
  const signOut = () =>
    account.run(async () => {
      pendingChanges = await session.countPendingChanges();
      if (pendingChanges === 0) await session.signOut();
    });

  const download = () =>
    account.run(async () => downloadJson(`gamebox-mis-datos-${new Date().toISOString().slice(0, 10)}.json`, await api.exportMyData()));
</script>

{#if profile}
  <h1>Perfil</h1>

  <div class="mt-6 grid items-start gap-6 lg:grid-cols-2">
    <form class="panel grid gap-4" onsubmit={save}>
      <h2>Tus datos</h2>
      {#if hasProvisionalName}
        <p role="status">
          El usuario que pediste no estaba disponible y te hemos asignado uno provisional. Elige
          otro.
        </p>
      {/if}
      <label class="field">
        Tu nombre
        <input class="input" bind:value={displayName} maxlength={DISPLAY_NAME_MAX} required />
      </label>
      <label class="field">
        Usuario
        <input
          class="input"
          bind:value={username}
          minlength="3"
          maxlength="24"
          autocapitalize="none"
          spellcheck="false"
          required
        />
      </label>
      <label class="field">
        Año de nacimiento
        <input
          class="input disabled:cursor-not-allowed disabled:opacity-60"
          type="number"
          bind:value={birthYear}
          min={BIRTH_YEAR_MIN}
          max={BIRTH_YEAR_MAX}
          disabled={isBirthYearLocked}
        />
        <span class="hint">
          {isBirthYearLocked
            ? 'Para proteger a los menores, solo un administrador puede corregirlo.'
            : 'Es opcional y nadie más lo ve.'}
        </span>
      </label>
      <label class="field">
        Experiencia con juegos: {experience} de 5
        <input type="range" bind:value={experience} min="1" max="5" step="1" aria-valuetext={LEVELS[experience - 1]} />
        <span class="hint">{LEVELS[experience - 1]}</span>
      </label>
      <label class="field">
        Quién puede ver tu perfil
        <select class="input" bind:value={privacy}>
          {#each PRIVACY as { value, label } (value)}
            <option {value}>{label}</option>
          {/each}
        </select>
        <span class="hint">Con «Nadie», tus amigos y grupos solo verán tu usuario.</span>
      </label>
      {#if saving.error}<p class="text-danger" role="alert">{saving.error}</p>{/if}
      <div class="flex items-center gap-3">
        <button class="btn" disabled={saving.busy}>{saving.busy ? 'Guardando…' : 'Guardar cambios'}</button>
        <span role="status" class="hint">{isDirty ? 'Tienes cambios sin guardar' : saved ? 'Cambios guardados' : ''}</span>
      </div>
    </form>

    <div class="grid gap-6">
      <PreferencesPanel />
      <PushPanel />

      <section class="panel grid justify-items-start gap-4" aria-labelledby="devices-title">
        <h2 id="devices-title">Dispositivos</h2>
        <p class="text-muted">Encuentra los juegos que ya tienes instalados y mira si hay una versión nueva.</p>
        <div class="flex flex-wrap gap-3">
          {#if install.isOffered}<button type="button" class="btn" onclick={() => void install.ask()}>Instalar GameBox</button>{/if}
          <a class="btn btn-quiet" href="#/dispositivos">Ver este dispositivo</a>
        </div>
        <p class="hint">
          GameBox {import.meta.env.VITE_APP_VERSION}.
          <a class="font-semibold underline" href="https://github.com/Danix29/GameBox/releases" target="_blank" rel="noreferrer">Qué hay de nuevo</a>
        </p>
      </section>

      <ShareApp />

      <section class="panel grid justify-items-start gap-4" aria-labelledby="account-title">
        <h2 id="account-title">Tu cuenta</h2>
        <div class="flex flex-wrap items-center gap-3">
          <p class="hint" role="status">
            {#if librarySync.status === 'syncing'}Sincronizando…
            {:else if librarySync.status === 'offline'}Sin conexión.
            {:else if librarySync.status === 'error'}No se ha podido sincronizar. {librarySync.error}
            {:else if librarySync.lastSync}Todo guardado en tu cuenta el {formatDate(librarySync.lastSync, 'moment')}.{/if}
          </p>
          <button class="btn btn-quiet" disabled={librarySync.status === 'syncing'} onclick={() => librarySync.request()}>
            Sincronizar ahora
          </button>
        </div>
        <p class="text-muted">
          Puedes llevarte una copia de todo lo que guardamos sobre ti, en formato JSON.
        </p>
        {#if runtime === 'android'}
          <p class="hint">Desde la aplicación no se puede. Entra en GameBox con un navegador para descargarla.</p>
        {:else}
          <button class="btn btn-quiet" disabled={account.busy} onclick={download}>
            Descargar mis datos
          </button>
        {/if}
        <button
          class="btn btn-quiet"
          disabled={account.busy}
          onclick={signOut}
        >
          Cerrar sesión
        </button>
        <button class="btn btn-danger" onclick={() => (confirmingDelete = true)}>
          Borrar mi cuenta
        </button>
        {#if account.error}<p class="text-danger" role="alert">{account.error}</p>{/if}
      </section>
    </div>
  </div>

  {#if pendingChanges > 0}
    <ConfirmDialog
      title="Hay cambios sin guardar en tu cuenta"
      body={`No hemos podido enviar ${pendingChanges === 1 ? '1 cambio' : `${pendingChanges} cambios`} de tus juegos o partidas. Si cierras sesión ahora se perderán. Conéctate y vuelve a intentarlo para conservarlos.`}
      confirmLabel="Cerrar sesión y perderlos"
      onconfirm={() => session.signOut()}
      onclose={() => (pendingChanges = 0)}
    />
  {/if}

  {#if confirmingDelete}
    <ConfirmDialog
      title="Borrar tu cuenta"
      body="Se borrarán tu perfil, tu biblioteca, tus amistades y los grupos que has creado, también para el resto de miembros. No se puede deshacer."
      confirmLabel="Borrar mi cuenta"
      phrase={profile.username}
      onconfirm={() => session.deleteAccount()}
      onclose={() => (confirmingDelete = false)}
    />
  {/if}
{/if}
