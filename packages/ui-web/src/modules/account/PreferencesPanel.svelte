<script lang="ts">
  import type { ThemeMode, UiMode } from '@gamebox/core/constants';
  import { Action } from '../../lib/action.svelte.ts';
  import type { PreferenceValues } from '../../lib/preferences-storage.ts';
  import { preferences } from '../../lib/preferences.svelte.ts';
  import { session } from '../../lib/session.svelte.ts';

  const THEMES: readonly { value: ThemeMode; label: string }[] = [
    { value: 'light', label: 'Claro' },
    { value: 'dark', label: 'Oscuro' },
    { value: 'oled', label: 'OLED' },
  ];
  const MODES: readonly { value: UiMode; label: string }[] = [
    { value: 'simple', label: 'Simple' },
    { value: 'advanced', label: 'Avanzado' },
  ];

  const action = new Action();
  const change = (patch: Partial<PreferenceValues>) =>
    void action.run(() => session.changePreferences(patch));
</script>

<section class="panel grid gap-5" aria-labelledby="preferences-title">
  <h2 id="preferences-title">Preferencias</h2>

  <fieldset disabled={action.busy}>
    <legend class="mb-2 font-semibold">Tema</legend>
    <div class="flex flex-wrap gap-2">
      {#each THEMES as { value, label } (value)}
        <label class="choice">
          <input
            type="radio"
            name="theme"
            {value}
            checked={preferences.theme === value}
            onchange={() => change({ theme: value })}
          />
          {label}
        </label>
      {/each}
    </div>
  </fieldset>

  <fieldset disabled={action.busy}>
    <legend class="mb-2 font-semibold">Interfaz</legend>
    <div class="flex flex-wrap gap-2">
      {#each MODES as { value, label } (value)}
        <label class="choice">
          <input
            type="radio"
            name="ui-mode"
            {value}
            checked={preferences.uiMode === value}
            onchange={() => change({ uiMode: value })}
          />
          {label}
        </label>
      {/each}
    </div>
    <p class="hint mt-2">El modo avanzado junta más la información y enseña más detalles.</p>
  </fieldset>

  <label class="flex items-start gap-3">
    <input
      type="checkbox"
      class="mt-1 size-5"
      disabled={action.busy}
      checked={preferences.parentalFilter}
      onchange={(event) => change({ parentalFilter: event.currentTarget.checked })}
    />
    <span>
      <span class="font-semibold">Filtro parental</span>
      <span class="hint block">Oculta en este dispositivo los juegos para mayores de 16 años.</span>
    </span>
  </label>

  {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}
</section>

<style>
  .choice {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    min-height: var(--control);
    padding-inline: 1rem;
    border: 2px solid var(--line);
    border-radius: 0.875rem;
    font-weight: 600;
    cursor: pointer;
  }

  .choice:has(:checked) {
    border-color: var(--ink);
  }
</style>
