<script lang="ts">
  import { readAndroidScan, type DetectedLocalGame } from '@gamebox/core';
  import { Action } from '../../lib/action.svelte.ts';
  import Switch from '../../lib/components/Switch.svelte';
  import { scanInstalledGames } from '../../lib/native/android.ts';
  import { toNativeError } from '../../lib/native/errors.ts';
  import ScanReview from './ScanReview.svelte';

  let includeUserApps = $state(false);
  let result = $state.raw<{ games: DetectedLocalGame[]; isComplete: boolean } | null>(null);
  const action = new Action();

  const scan = () =>
    action.run(async () => {
      const isComplete = includeUserApps;
      try {
        result = { games: readAndroidScan(await scanInstalledGames(isComplete)), isComplete };
      } catch (error) {
        throw toNativeError(error);
      }
    });
</script>

<section class="panel grid gap-4" aria-labelledby="scan-title">
  <h2 id="scan-title">Juegos de este móvil</h2>
  <p>Miramos qué aplicaciones tienes y las comparamos con tu biblioteca. No se guarda nada hasta que tú lo digas.</p>
  <Switch
    label="Mostrar también otras apps"
    hint="Algunos juegos no dicen que lo son. Salen sin marcar para que elijas."
    checked={includeUserApps}
    onchange={(isOn) => {
      includeUserApps = isOn;
      if (result) void scan();
    }}
  />
  <button type="button" class="btn justify-self-start" disabled={action.busy} onclick={scan}>
    {action.busy ? 'Buscando…' : 'Escanear juegos instalados en este dispositivo'}
  </button>
  {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}
  {#if result}
    <!-- Only the full list of apps proves that a game is no longer here. -->
    <ScanReview games={result.games} scannedPlatforms={result.isComplete ? ['android'] : []} />
  {/if}
</section>
