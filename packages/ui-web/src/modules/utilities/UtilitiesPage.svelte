<script lang="ts">
  import Tabs from '../../lib/components/Tabs.svelte';
  import {
    AREA_LABELS,
    listCompartments,
    loadHangout,
    loadPacks,
    loadParty,
    SHARED_SCREENS,
    SOLO_SCREENS,
  } from '../../lib/toolbox.ts';
  import { AREAS, parseToolbox, toolboxHash } from '../../lib/toolbox-view.ts';

  const COLORS = { mesa: 'var(--blue)', fiesta: 'var(--purple)', quedadas: 'var(--green)' } as const;

  let hash = $state(location.hash);
  let isJoining = $state(false);
  const view = $derived(parseToolbox(hash));
</script>

<svelte:window onhashchange={() => (hash = location.hash)} />

{#snippet opening()}<p class="text-muted" role="status">Sacándolo de la caja…</p>{/snippet}
{#snippet failed()}
  <p role="alert">No se ha podido abrir. Comprueba la conexión y recarga la página: después funcionará también sin ella.</p>
{/snippet}

<!-- The menu brings nothing with it: each tool is its own download. -->
{#if view.name === 'table'}
  {#key view.tool}
    {#await SHARED_SCREENS[view.tool]?.()}{@render opening()}{:then shared}
      {#if shared}<shared.default roomId={view.roomId} />{/if}
    {:catch}{@render failed()}{/await}
    {#await SOLO_SCREENS[view.tool]?.() then solo}
      {#if solo}<solo.default />{/if}
    {:catch}{@render failed()}{/await}
  {/key}
{:else if view.name === 'party'}
  {#key view.game}
    {#await loadParty()}{@render opening()}{:then { default: Party }}
      <Party game={view.game} roomId={view.roomId} />
    {:catch}{@render failed()}{/await}
  {/key}
{:else if view.name === 'packs'}
  {#key view.game}
    {#await loadPacks()}{@render opening()}{:then { default: Packs }}
      <Packs game={view.game} />
    {:catch}{@render failed()}{/await}
  {/key}
{:else if view.name === 'hangout'}
  {#key view.tool}
    {#await loadHangout()}{@render opening()}{:then { default: Hangout }}
      <Hangout tool={view.tool} />
    {:catch}{@render failed()}{/await}
  {/key}
{:else}
  <h1>Utilitarios</h1>
  <div style:--section={COLORS[view.area]}>
    <Tabs
      label="Tipo de utilitario"
      tabs={AREAS.map((id) => ({ id, label: AREA_LABELS[id] }))}
      selected={view.area}
      panelId="toolbox"
      onselect={(area) => (location.hash = toolboxHash({ name: 'menu', area, code: '' }))}
    />
    <div id="toolbox" role="tabpanel" aria-labelledby="tab-{view.area}">
      <ul class="tray">
        {#each listCompartments(view.area) as { label, hint, icon, href } (href)}
          <li>
            <a class="well" {href}>
              <svg viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d={icon} /></svg>
              <span class="min-w-0">
                <span class="block font-display text-lg leading-tight font-semibold break-words">{label}</span>
                <span class="block text-sm leading-snug">{hint}</span>
              </span>
            </a>
          </li>
        {/each}
      </ul>
    </div>
  </div>

  <section class="mt-6 max-w-md">
    {#if isJoining || view.code}
      <div class="panel">
        <h2 class="mb-3">Entrar en una sala</h2>
        {#await import('../../lib/live/JoinForm.svelte') then { default: JoinForm }}
          {#key view.code}<JoinForm code={view.code} />{/key}
        {:catch}{@render failed()}{/await}
      </div>
    {:else}
      <button type="button" class="btn btn-quiet" onclick={() => (isJoining = true)}>Entrar en una sala con código</button>
    {/if}
  </section>
{/if}

<style>
  /* The insert of a game box: one tray, with a wall of cardboard between the wells. */
  .tray {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 9.5rem), 1fr));
    gap: 0.5rem;
    padding: 0.5rem;
    border-radius: 1.75rem;
    background: color-mix(in srgb, var(--section) 34%, var(--ground));
  }

  .well {
    display: grid;
    align-content: space-between;
    gap: 1.25rem;
    height: 100%;
    min-height: 8.5rem;
    padding: 1rem;
    border-radius: 1.25rem;
    background: var(--section);
    color: #ffffff;
    box-shadow: inset 0 5px 0 rgb(0 0 0 / 0.28);
  }

  .well svg {
    width: 2.75rem;
    height: 2.75rem;
    transition: transform 160ms cubic-bezier(0.2, 0.9, 0.3, 1.3);
  }

  /* Taking a piece out of its place. */
  .well:hover svg,
  .well:focus-visible svg {
    transform: translateY(-5px) rotate(-6deg);
  }

  .well:active svg {
    transform: scale(0.92);
  }

  :global([data-theme='oled']) .tray {
    background: #000000;
    box-shadow: inset 0 0 0 2px var(--line);
  }

  @media (min-width: 640px) {
    .tray {
      grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
    }
  }
</style>
