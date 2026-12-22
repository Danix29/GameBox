<script lang="ts">
  import { readDesktopScan, type DesktopScan, type LocalSource, type SourceState } from '@gamebox/core';
  import { Action } from '../../lib/action.svelte.ts';
  import Switch from '../../lib/components/Switch.svelte';
  import * as desktop from '../../lib/native/desktop.ts';
  import { toNativeError } from '../../lib/native/errors.ts';
  import { loadDesktopConfig, ROM_PLATFORMS, saveDesktopConfig } from './desktop-config.ts';
  import ScanReview from './ScanReview.svelte';

  const PROBLEMS: Record<Exclude<SourceState, 'ok'>, string> = {
    not_found: 'No está en este ordenador.',
    in_use: 'Está abierto y no deja leer su biblioteca. Ciérralo y busca otra vez.',
    needs_export: 'Su biblioteca solo se puede leer desde un archivo. Expórtala en Playnite a JSON o CSV y elígelo aquí.',
    unreadable: 'No hemos podido leer su biblioteca.',
  };

  let config = $state(loadDesktopConfig());
  let result = $state.raw<DesktopScan | null>(null);
  const action = new Action();
  const hasSources = $derived(
    config.steam || config.epic || config.hydra || config.playnite || config.romFolders.length > 0,
  );

  /** A result belongs to the settings it was made with. */
  function change(patch: Partial<typeof config>) {
    Object.assign(config, patch);
    saveDesktopConfig($state.snapshot(config));
    result = null;
  }

  const run = (task: () => Promise<void>) =>
    void action.run(async () => {
      try {
        await task();
      } catch (error) {
        throw toNativeError(error);
      }
    });

  const scan = () =>
    run(async () => {
      result = null;
      result = readDesktopScan(await desktop.scanComputer($state.snapshot(config)));
    });

  const addFolder = () =>
    run(async () => {
      const path = await desktop.pickRomFolder();
      if (!path || config.romFolders.some((folder) => folder.path === path)) return;
      change({ romFolders: [...config.romFolders, { path, platformId: ROM_PLATFORMS[0].id }] });
    });
  const chooseHydra = () =>
    run(async () => {
      const path = await desktop.pickHydraFolder();
      if (path) change({ hydra: true, hydraFolder: path });
    });
  const chooseExport = () =>
    run(async () => {
      const path = await desktop.pickPlayniteExport();
      if (path) change({ playnite: true, playniteExport: path });
    });

  function describe({ state, isPartial, count }: DesktopScan['sources'][number]): string {
    if (state !== 'ok') return PROBLEMS[state];
    const found = count === 1 ? '1 juego.' : `${count} juegos.`;
    return isPartial ? `${found} Hay partes que no hemos podido leer.` : found;
  }

  const reportOf = (source: LocalSource) => result?.sources.find((report) => report.source === source);
  const romReports = $derived(result?.sources.filter(({ source }) => source === 'emulator_rom') ?? []);
</script>

{#snippet outcome(report: DesktopScan['sources'][number] | undefined)}
  {#if report}<p class="hint pl-8" role="status">{describe(report)}</p>{/if}
{/snippet}

<section class="panel grid gap-5" aria-labelledby="scan-title">
  <div class="grid gap-2">
    <h2 id="scan-title">Juegos de este ordenador</h2>
    <p>Solo leemos los nombres y los comparamos con tu biblioteca. No se guarda nada hasta que tú lo digas.</p>
  </div>

  <fieldset class="grid gap-3" disabled={action.busy}>
    <legend class="mb-2 font-semibold">Dónde buscar</legend>
    <div>
      <Switch label="Steam" checked={config.steam} onchange={(steam) => change({ steam })} />
      {@render outcome(reportOf('steam_local'))}
    </div>
    <div>
      <Switch label="Epic Games" checked={config.epic} onchange={(epic) => change({ epic })} />
      {@render outcome(reportOf('epic_local'))}
    </div>
    <div class="grid justify-items-start gap-2">
      <Switch
        label="Hydra Launcher"
        hint={config.hydraFolder ?? 'En su carpeta de siempre'}
        checked={config.hydra}
        onchange={(hydra) => change({ hydra })}
      />
      {@render outcome(reportOf('hydra'))}
      <div class="flex flex-wrap gap-2 pl-8">
        <button type="button" class="btn btn-quiet" onclick={chooseHydra}>Elegir otra carpeta de Hydra</button>
        {#if config.hydraFolder}
          <button type="button" class="btn btn-quiet" onclick={() => change({ hydraFolder: null })}>
            Usar la de siempre
          </button>
        {/if}
      </div>
    </div>
    <div class="grid justify-items-start gap-2">
      <Switch
        label="Playnite"
        hint={config.playniteExport ?? 'Hace falta un archivo exportado'}
        checked={config.playnite}
        onchange={(playnite) => change({ playnite })}
      />
      {@render outcome(reportOf('playnite'))}
      <button type="button" class="btn btn-quiet ml-8" onclick={chooseExport}>Elegir archivo de Playnite</button>
    </div>
  </fieldset>

  <fieldset class="grid justify-items-start gap-3" disabled={action.busy}>
    <legend class="mb-2 font-semibold">Carpetas de ROMs</legend>
    {#if config.romFolders.length > 0}
      <ul class="grid w-full gap-4">
        {#each config.romFolders as folder, index (folder.path)}
          <li class="grid gap-2">
            <p class="font-semibold break-all">{folder.path}</p>
            <div class="flex flex-wrap items-center gap-2">
              <select
                class="input w-auto"
                aria-label="Consola de {folder.path}"
                value={folder.platformId}
                onchange={(event) => {
                  const platformId = event.currentTarget.value;
                  change({
                    romFolders: config.romFolders.map((other) => (other === folder ? { ...other, platformId } : other)),
                  });
                }}
              >
                {#each ROM_PLATFORMS as { id, label } (id)}<option value={id}>{label}</option>{/each}
              </select>
              <button
                type="button"
                class="btn btn-quiet"
                aria-label="Quitar {folder.path}"
                onclick={() => change({ romFolders: config.romFolders.filter((other) => other !== folder) })}
              >
                Quitar
              </button>
            </div>
            {#if romReports[index]}
              <p class="hint" role="status">
                {romReports[index].state === 'not_found'
                  ? 'No encontramos esta carpeta. Quítala y elígela otra vez.'
                  : describe(romReports[index])}
              </p>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
    <button type="button" class="btn btn-quiet" onclick={addFolder}>Añadir carpeta de ROMs</button>
  </fieldset>

  <button type="button" class="btn justify-self-start" disabled={action.busy || !hasSources} onclick={scan}>
    {action.busy ? 'Un momento…' : 'Buscar juegos'}
  </button>
  {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}
  {#if result}<ScanReview games={result.games} scannedPlatforms={result.scannedPlatforms} />{/if}
</section>
