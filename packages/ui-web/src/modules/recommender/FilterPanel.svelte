<script lang="ts">
  import MoodFilters from '../../lib/components/MoodFilters.svelte';
  import Switch from '../../lib/components/Switch.svelte';
  import type { GameNight } from './night.svelte.ts';

  const { night }: { night: GameNight } = $props();

  const minors = $derived(night.minors.map(({ name }) => name).join(', '));
</script>

<section class="panel grid gap-5" aria-label="Qué os apetece">
  <MoodFilters filters={night.setup.filters} onfilter={(patch) => night.filter(patch)} />

  <Switch
    label="Incluir juegos de fiesta de la app"
    hint="Impostor, Pictionary, Tabú y cinco más. No hace falta tener nada."
    checked={night.setup.filters.includeBuiltinParty}
    onchange={(includeBuiltinParty) => night.filter({ includeBuiltinParty })}
  />

  <div>
    <Switch
      label="Filtro parental"
      hint="Quita los juegos para mayores de 16."
      checked={night.hidesMature}
      onchange={(parentalFilter) => night.filter({ parentalFilter })}
    />
    {#if minors}
      <p class="mt-2 rounded-xl border-2 border-(--yellow) px-3 py-2 text-sm" role="status">
        {night.hidesMature
          ? `Está activado porque juega gente menor de 16: ${minors}.`
          : `Ojo: juega gente menor de 16 (${minors}) y pueden salir juegos para mayores.`}
      </p>
    {/if}
  </div>
</section>
