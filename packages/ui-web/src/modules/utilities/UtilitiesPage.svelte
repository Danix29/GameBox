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
  <div>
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
                <span class="block text-lg leading-tight font-semibold break-words">{label}</span>
                <span class="block hint leading-snug">{hint}</span>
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
  .tray {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }

  /* The first one is the big one, and an odd one at the end fills its row. */
  li:is(:first-child, :last-child:nth-child(even)) {
    grid-column: span 2;
  }

  .well {
    display: grid;
    align-content: space-between;
    gap: 1rem;
    height: 100%;
    min-height: 8.5rem;
    padding: 1rem;
    border-radius: var(--radius);
    background: var(--surface);
    transition: transform 220ms var(--ease-out);
  }

  .well:active {
    transform: scale(0.985);
  }

  .well svg {
    width: 2.25rem;
    height: 2.25rem;
    color: var(--accent-text);
  }

  li:first-child .well {
    background: var(--accent);
    color: var(--on-accent);
  }

  li:first-child :is(svg, .hint) {
    color: inherit;
  }

  @media (min-width: 640px) {
    .tray {
      grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
    }

    li:last-child:nth-child(even) {
      grid-column: auto;
    }
  }
</style>
