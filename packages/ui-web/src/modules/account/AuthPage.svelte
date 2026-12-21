<script lang="ts">
  import { DISPLAY_NAME_MAX } from '@gamebox/core/constants';
  import { Action } from '../../lib/action.svelte.ts';
  import * as api from '../../lib/api.ts';
  import { session } from '../../lib/session.svelte.ts';
  import PreferencesPanel from './PreferencesPanel.svelte';

  const PASSWORD_MIN = 10;

  let mode = $state<'sign-in' | 'sign-up'>('sign-in');
  let email = $state('');
  let password = $state('');
  let username = $state('');
  let displayName = $state('');
  let confirmationSentTo = $state('');
  const action = new Action();
  const isSignUp = $derived(mode === 'sign-up');

  function submit(event: SubmitEvent) {
    event.preventDefault();
    void action.run(async () => {
      if (isSignUp) {
        const { needsConfirmation } = await api.signUp({ email, password, username, displayName });
        if (needsConfirmation) {
          confirmationSentTo = email;
          mode = 'sign-in';
          password = '';
          return;
        }
      } else {
        await api.signIn(email, password);
      }
      await session.refresh();
    });
  }

  function switchMode() {
    mode = isSignUp ? 'sign-in' : 'sign-up';
    action.error = '';
    confirmationSentTo = '';
  }
</script>

<h1>{isSignUp ? 'Crear cuenta' : 'Entrar'}</h1>

<div class="mt-6 grid max-w-xl gap-6">
  {#if confirmationSentTo}
    <p class="panel" role="status">
      Hemos enviado un enlace a {confirmationSentTo}. Ábrelo para confirmar tu cuenta y vuelve aquí
      para entrar.
    </p>
  {/if}

  <form class="panel grid gap-4" onsubmit={submit}>
    {#if isSignUp}
      <label class="field">
        Tu nombre
        <input
          class="input"
          bind:value={displayName}
          maxlength={DISPLAY_NAME_MAX}
          autocomplete="nickname"
          required
        />
      </label>
      <label class="field">
        Usuario
        <input
          class="input"
          bind:value={username}
          minlength="3"
          maxlength="24"
          autocomplete="username"
          autocapitalize="none"
          spellcheck="false"
          required
        />
        <span class="hint">
          Tus amigos te encontrarán con él. Usa letras minúsculas, números y guiones bajos.
        </span>
      </label>
    {/if}
    <label class="field">
      Correo
      <input class="input" type="email" bind:value={email} autocomplete="email" required />
    </label>
    <label class="field">
      Contraseña
      <input
        class="input"
        type="password"
        bind:value={password}
        minlength={isSignUp ? PASSWORD_MIN : undefined}
        autocomplete={isSignUp ? 'new-password' : 'current-password'}
        required
      />
      {#if isSignUp}<span class="hint">Al menos {PASSWORD_MIN} caracteres.</span>{/if}
    </label>
    {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}
    <div class="flex flex-wrap gap-3">
      <button class="btn" disabled={action.busy}>{isSignUp ? 'Crear cuenta' : 'Entrar'}</button>
      <button type="button" class="btn btn-quiet" onclick={switchMode}>
        {isSignUp ? 'Ya tengo cuenta' : 'Crear una cuenta nueva'}
      </button>
    </div>
  </form>

  <PreferencesPanel />
</div>
