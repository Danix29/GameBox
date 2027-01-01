<script lang="ts">
  import Icon from './lib/components/Icon.svelte';
  import Logo from './lib/components/Logo.svelte';
  import Toaster from './lib/components/Toaster.svelte';
  import { player } from './lib/music/player.svelte.ts';
  import { fitLabels } from './lib/fit-labels.ts';
  import { ACCOUNT, matchRoute, SECTIONS, type Route } from './lib/routes.ts';
  import { trackScroll } from './lib/scroll.ts';
  import { session } from './lib/session.svelte.ts';

  let hash = $state(location.hash);
  let isOnline = $state(navigator.onLine);
  const route = $derived(matchRoute(hash));
  const needsSignIn = $derived(route.requiresAccount && session.status === 'signed-out');
  /** Where the mark of the menu goes. The account has its own place. */
  const place = $derived(SECTIONS.indexOf(route));
  const page = $derived(
    needsSignIn ? import('./modules/account/AuthPage.svelte') : route.load(),
  );

  void session.start();

  $effect(() => {
    document.title = `${route.label} | GameBox`;
  });

  const scroll = trackScroll();
  function onhashchange({ oldURL }: HashChangeEvent) {
    const before = route;
    scroll.leave(oldURL);
    hash = location.hash;
    void scroll.enter();
    // Whoever does not see the screen lands on the new section, and not on the menu again.
    if (route !== before) document.getElementById('contenido')?.focus({ preventScroll: true });
  }

  /** The file is already here when the finger lifts. */
  const warm = new WeakSet<Route>();
  function warmUp(section: Route) {
    if (warm.has(section)) return;
    warm.add(section);
    // Without connection it deserves another try.
    section.load().catch(() => warm.delete(section));
  }

  /** Alt and a number, as the tabs of a browser. */
  function onkeydown(event: KeyboardEvent) {
    const section = SECTIONS[Number(/^Digit([1-9])$/.exec(event.code)?.[1]) - 1];
    if (!section || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (document.querySelector('dialog[open]')) return;
    event.preventDefault();
    location.hash = `#${section.path}`;
  }
</script>

<svelte:window {onhashchange} {onkeydown} ononline={() => (isOnline = true)} onoffline={() => (isOnline = false)} />

<a href="#contenido" class="skip btn" onclick={(event) => {
  // The hash belongs to the router, so move focus by hand.
  event.preventDefault();
  document.getElementById('contenido')?.focus();
}}>Saltar al contenido</a>

<div class="shell">
  <header class="app-head">
    <a href="#/biblioteca" class="brand"><Logo size={30} />GameBox</a>
    <div class="flex items-center gap-1">
      {#if !isOnline}<span class="tag" role="status">Sin conexión</span>{/if}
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

  <nav aria-label="Secciones" class="app-nav" {@attach fitLabels}>
    <div class="sections app-sections" style:--at={Math.max(0, place)}>
      {#each SECTIONS as section, index (section.path)}
        <a
          href="#{section.path}"
          class="section app-section"
          data-fit-box
          aria-keyshortcuts="Alt+{index + 1}"
          onpointerenter={() => warmUp(section)}
          onpointerdown={() => warmUp(section)}
          aria-current={route === section ? 'page' : undefined}
        >
          <Icon name={section.icon} />
          <span class="md:hidden" data-fit-name>{section.shortLabel ?? section.label}</span>
          <span class="hidden md:inline">{section.label}</span>
        </a>
      {/each}
      <span class={['mark app-mark', { 'is-away': place < 0 }]}></span>
    </div>
    <a
      href="#{ACCOUNT.path}"
      class="account-row"
      aria-current={route === ACCOUNT ? 'page' : undefined}
    >
      <Icon name="meeple" />
      <span class="truncate">{session.profile?.display_name ?? 'Entrar'}</span>
    </a>
  </nav>

  <main id="contenido" tabindex="-1" class="app-main min-w-0 px-5 pt-2 outline-none md:p-0">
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
        <!-- One broken section must not take the menu with it. -->
        <svelte:boundary onerror={(error) => console.error(error)}>
          <Page />
          <!-- eslint-disable-next-line @typescript-eslint/no-unused-vars -->
          {#snippet failed(_error, reset)}
            <div class="panel grid max-w-xl justify-items-start gap-4" role="alert">
              <p>Algo ha fallado en esta sección. Tus datos siguen guardados.</p>
              <div class="flex flex-wrap gap-3">
                <button class="btn" onclick={reset}>Volver a intentarlo</button>
                <button class="btn btn-quiet" onclick={() => location.reload()}>Recargar GameBox</button>
              </div>
            </div>
          {/snippet}
        </svelte:boundary>
      {:catch}
        <div class="panel grid max-w-xl justify-items-start gap-4" role="alert">
          <p>No se ha podido abrir esta sección. Puede que haya una versión nueva o que no tengas conexión.</p>
          <button class="btn" onclick={() => location.reload()}>Recargar GameBox</button>
        </div>
      {/await}
    {/if}
  </main>
</div>

<Toaster />

<!-- Outside of the page, so that changing section does not stop it. -->
{#if player.isOpen}
  {#await import('./lib/music/MiniPlayer.svelte') then { default: MiniPlayer }}
    <MiniPlayer />
  {:catch}
    <p class="sr-only" role="alert">No se ha podido abrir el reproductor. Comprueba la conexión.</p>
  {/await}
{/if}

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

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: calc(0.75rem + env(safe-area-inset-top)) 1.25rem 0.75rem;
  }

  .brand {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 2.75rem;
    font-size: 1.375rem;
    font-weight: 600;
    letter-spacing: -0.03em;
  }

  .account {
    display: grid;
    place-items: center;
    width: 2.75rem;
    height: 2.75rem;
    margin-right: -0.625rem;
  }

  .account-row {
    display: none;
  }

  .account[aria-current] {
    color: var(--accent-text);
  }

  .account-row[aria-current] {
    color: var(--bar-hover, var(--accent-text));
    text-decoration: underline;
    text-underline-offset: 4px;
  }

  main {
    padding-bottom: calc(8rem + var(--dock, 0px));
  }

  /* Phone: a bar at the bottom. Only the mark moves; it is used all day long, so it is quick. */
  nav {
    position: fixed;
    inset: auto 0 0;
    z-index: 10;
    padding: 0 0.375rem env(safe-area-inset-bottom);
    background: var(--bar, var(--ground));
    border-top: 1px solid var(--bar-line, var(--line));
  }

  .sections {
    position: relative;
    /* A skin may make the mark as big as the section, and it goes behind its name. */
    isolation: isolate;
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }

  .section {
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 0.1875rem;
    min-height: 3.875rem;
    color: var(--bar-ink, var(--muted));
    font-size: calc(0.6875rem * var(--fit, 1));
    font-weight: 600;
  }

  .section[aria-current] {
    color: var(--bar-on, var(--accent-text));
  }

  .section:focus-visible {
    outline-offset: -3px;
  }

  .mark {
    position: absolute;
    z-index: -1;
    top: var(--mark-top, -1px);
    left: 0;
    width: calc(100% / 6);
    height: var(--mark-height, 3px);
    transform: translateX(calc(var(--at) * 100%));
    transition: transform 180ms var(--ease-out);
    pointer-events: none;
  }

  .mark::before {
    content: '';
    position: absolute;
    inset: 0 var(--mark-inset, 22%);
    border-radius: var(--mark-radius, 0);
    background: var(--bar-mark, var(--bar-tick, var(--accent-text)));
  }

  .is-away {
    opacity: 0;
  }

  @media (min-width: 768px) {
    .shell {
      display: grid;
      grid-template-columns: 13rem minmax(0, 1fr);
      grid-template-rows: auto 1fr;
      column-gap: 4rem;
      row-gap: 1.5rem;
      max-width: 80rem;
      min-height: 100dvh;
      margin-inline: auto;
      padding: max(2rem, env(safe-area-inset-top)) max(2rem, env(safe-area-inset-right))
        max(2rem, env(safe-area-inset-bottom)) max(2rem, env(safe-area-inset-left));
    }

    header {
      position: sticky;
      top: 2rem;
      grid-column: 1;
      min-height: 3rem;
      padding: 0;
      z-index: 15;
    }

    .account {
      display: none;
    }

    .shell > main {
      grid-column: 2;
      grid-row: 1 / span 2;
      padding-bottom: var(--dock, 0px);
    }

    nav {
      position: sticky;
      top: 6.5rem;
      /* Stretched to the height of the page it would have nowhere to stick. */
      align-self: start;
      inset-inline: auto;
      padding: var(--bar-pad, 0);
      border: 0;
      border-radius: var(--radius);
    }

    .sections {
      grid-template-columns: 1fr;
      border-left: 1px solid var(--bar-line, var(--line));
    }

    .section {
      grid-template-columns: auto 1fr;
      justify-items: start;
      align-items: center;
      gap: 0.75rem;
      min-height: 3rem;
      padding-inline: 1rem;
      font-size: 1.0625rem;
    }

    .section:hover:not([aria-current]) {
      color: var(--bar-hover, var(--ink));
    }

    .mark {
      top: 0;
      left: var(--mark-left, -2px);
      width: var(--mark-width, 3px);
      height: 3rem;
      transform: translateY(calc(var(--at) * 100%));
    }

    .mark::before {
      inset: 0;
    }

    .account-row {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      min-height: 3rem;
      margin-top: 1rem;
      padding-inline: 1rem;
      color: var(--bar-hover, var(--ink));
      font-weight: 600;
    }
  }
</style>
