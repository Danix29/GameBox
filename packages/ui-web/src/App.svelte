<script lang="ts">
  import Icon from './lib/components/Icon.svelte';
  import { fitLabels } from './lib/fit-labels.ts';
  import { ACCOUNT, matchRoute, SECTIONS } from './lib/routes.ts';
  import { session } from './lib/session.svelte.ts';

  let hash = $state(location.hash);
  const route = $derived(matchRoute(hash));
  const needsSignIn = $derived(route.requiresAccount && session.status === 'signed-out');
  const page = $derived(
    needsSignIn ? import('./modules/account/AuthPage.svelte') : route.load(),
  );

  void session.start();

  $effect(() => {
    document.title = `${route.label} | GameBox`;
  });
</script>

<svelte:window onhashchange={() => (hash = location.hash)} />

<a href="#contenido" class="skip btn" onclick={(event) => {
  // The hash belongs to the router, so move focus by hand.
  event.preventDefault();
  document.getElementById('contenido')?.focus();
}}>Saltar al contenido</a>

<div class="shell">
  <header class="flex items-center justify-between gap-3 px-4 pt-[calc(1rem+env(safe-area-inset-top))] md:px-0 md:pt-0">
    <a href="#/biblioteca" class="font-display text-2xl font-bold">GameBox</a>
    <div class="flex gap-2">
      {#if session.myId}
        {#await import('./lib/components/Inbox.svelte') then { default: Inbox }}
          {#key session.myId}<Inbox profileId={session.myId} />{/key}
        {:catch}<!-- The rest of the app does not need it. -->{/await}
      {/if}
      <a
        href="#{ACCOUNT.path}"
        class="account"
        aria-label={session.profile ? `Perfil de ${session.profile.display_name}` : 'Entrar'}
        aria-current={route === ACCOUNT ? 'page' : undefined}
      >
        <Icon name="meeple" />
      </a>
    </div>
  </header>

  <nav aria-label="Secciones" class="shelf" {@attach fitLabels}>
    {#each SECTIONS as section (section.path)}
      <a
        href="#{section.path}"
        class="box"
        data-fit-box
        style:background={section.color}
        style:color={section.ink}
        aria-current={route === section ? 'page' : undefined}
      >
        <Icon name={section.icon} />
        <span class="md:hidden" data-fit-name>{section.shortLabel ?? section.label}</span>
        <span class="hidden md:inline">{section.label}</span>
      </a>
    {/each}
    <a
      href="#{ACCOUNT.path}"
      class="account-row"
      aria-current={route === ACCOUNT ? 'page' : undefined}
    >
      <Icon name="meeple" />
      <span class="truncate">{session.profile?.display_name ?? 'Entrar'}</span>
    </a>
  </nav>

  <main id="contenido" tabindex="-1" class="min-w-0 px-4 pt-4 pb-32 outline-none md:p-0">
    {#if route.requiresAccount && session.status === 'loading'}
      <p class="text-muted" role="status">Abriendo tu cuenta…</p>
    {:else if route.requiresAccount && session.status === 'error'}
      <div class="panel grid max-w-xl justify-items-start gap-4" role="alert">
        <p>{session.error}</p>
        <button class="btn" onclick={() => session.refresh()}>Volver a intentarlo</button>
      </div>
    {:else}
      {#await page}
        <p class="text-muted" role="status">Cargando…</p>
      {:then { default: Page }}
        <Page />
      {:catch}
        <div class="panel grid max-w-xl justify-items-start gap-4" role="alert">
          <p>No se ha podido abrir esta sección. Puede que haya una versión nueva o que no tengas conexión.</p>
          <button class="btn" onclick={() => location.reload()}>Recargar GameBox</button>
        </div>
      {/await}
    {/if}
  </main>
</div>

<style>
  .skip {
    position: fixed;
    top: 0.5rem;
    left: 0.5rem;
    z-index: 20;
    transform: translateY(-200%);
  }

  .skip:focus {
    transform: none;
  }

  .account,
  .account-row {
    color: var(--ink);
    background: var(--surface);
    border: 2px solid var(--line);
  }

  .account {
    display: grid;
    place-items: center;
    width: 3rem;
    height: 3rem;
    border-radius: 999px;
  }

  .account-row {
    display: none;
  }

  .account[aria-current],
  .account-row[aria-current] {
    border-color: var(--ink);
  }

  /* Phone: box lids along the bottom; the open one is lifted. */
  .shelf {
    position: fixed;
    inset: auto 0 0;
    z-index: 10;
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 0.25rem;
    padding: 0.625rem 0.375rem calc(0.5rem + env(safe-area-inset-bottom));
    background: var(--ground);
    border-top: 2px solid var(--line);
  }

  .box {
    display: grid;
    justify-items: center;
    gap: 0.125rem;
    padding: 0.5rem 0 0.375rem;
    border-radius: 0.75rem;
    font-family: var(--font-display);
    font-size: calc(0.6875rem * var(--fit, 1));
    font-weight: 600;
    transition: transform 180ms cubic-bezier(0.2, 0.9, 0.3, 1.2);
  }

  .box[aria-current] {
    transform: translateY(-0.75rem);
    /* Outside, where it does not take room from the name. */
    outline: 3px solid var(--ink);
  }

  /* Desktop: a pile of boxes seen from the side; the open one is pulled out. */
  @media (min-width: 768px) {
    .shell {
      display: grid;
      grid-template-columns: 15rem minmax(0, 1fr);
      grid-template-rows: auto 1fr;
      column-gap: 3.5rem;
      row-gap: 1.5rem;
      max-width: 80rem;
      min-height: 100dvh;
      margin-inline: auto;
      padding: max(2rem, env(safe-area-inset-top)) max(2rem, env(safe-area-inset-right))
        max(2rem, env(safe-area-inset-bottom)) max(2rem, env(safe-area-inset-left));
    }

    .shell > header {
      position: sticky;
      top: 2rem;
      grid-column: 1;
      min-height: 3rem;
      z-index: 15;
    }

    .account {
      display: none;
    }

    .shell > main {
      grid-column: 2;
      grid-row: 1 / span 2;
    }

    .shelf {
      position: sticky;
      top: 6.5rem;
      /* Stretched to the height of the page it would have nowhere to stick. */
      align-self: start;
      inset-inline: auto;
      grid-template-columns: 1fr;
      align-content: start;
      gap: 0.25rem;
      padding: 0;
      border: 0;
    }

    .box {
      grid-template-columns: auto 1fr;
      justify-items: start;
      align-items: center;
      gap: 0.75rem;
      min-height: 3.75rem;
      padding: 0 1rem;
      border-radius: 0.5rem;
      font-size: 1.125rem;
      box-shadow: inset 0 -6px 0 rgb(0 0 0 / 0.18);
    }

    .box:hover:not([aria-current]) {
      transform: translateX(0.375rem);
    }

    .box[aria-current] {
      transform: translateX(1.25rem);
    }

    .account-row {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      min-height: 3.25rem;
      margin-top: 1.25rem;
      padding-inline: 1rem;
      border-radius: 0.875rem;
      font-weight: 600;
    }
  }
</style>
