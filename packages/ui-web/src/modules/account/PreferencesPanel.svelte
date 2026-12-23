<script lang="ts">
  import type { UiMode } from '@gamebox/core/constants';
  import { Action } from '../../lib/action.svelte.ts';
  import SlideSelector from '../../lib/components/SlideSelector.svelte';
  import { choicePatch, type PreferenceValues } from '../../lib/preferences-storage.ts';
  import { preferences } from '../../lib/preferences.svelte.ts';
  import { session } from '../../lib/session.svelte.ts';

  const THEMES = [
    {
      value: 'light',
      label: 'Claro',
      icon: 'M12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10zM11 1h2v4h-2zM11 19h2v4h-2zM1 11h4v2H1zM19 11h4v2h-4zM3.500 4.900l1.400-1.400 2.900 2.900-1.400 1.400zM16.200 17.600l1.400-1.400 2.900 2.900-1.400 1.400zM19.100 3.500l1.400 1.400-2.900 2.900-1.400-1.400zM6.400 16.200l1.400 1.400-2.900 2.900-1.400-1.400z',
    },
    { value: 'dark', label: 'Oscuro', icon: 'M10 2.200A10 10 0 1 0 21.800 14 8 8 0 0 1 10 2.200z' },
    { value: 'auto', label: 'Automático', icon: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm0 2v16a8 8 0 0 0 0-16z' },
  ] as const;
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

  <div class="grid gap-2">
    <h3>Tema</h3>
    <SlideSelector
      label="Tema"
      options={THEMES}
      value={preferences.themeChoice}
      disabled={action.busy}
      onchange={(choice) => change(choicePatch(choice))}
    />
    <p class="hint">En automático, GameBox sigue el tema de este dispositivo.</p>
  </div>

  <div class="grid gap-2">
    <h3>Interfaz</h3>
    <SlideSelector
      label="Interfaz"
      options={MODES}
      value={preferences.uiMode}
      disabled={action.busy}
      onchange={(uiMode) => change({ uiMode })}
    />
    <p class="hint">El modo avanzado junta más la información y enseña más detalles.</p>
  </div>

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
