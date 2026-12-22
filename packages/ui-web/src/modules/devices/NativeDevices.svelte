<script lang="ts">
  import type { Runtime } from '../../lib/native/runtime.ts';
  import { library } from '../../lib/library.svelte.ts';
  import { session } from '../../lib/session.svelte.ts';
  import AndroidScan from './AndroidScan.svelte';
  import DesktopScan from './DesktopScan.svelte';
  import UpdateCenter from './UpdateCenter.svelte';

  const { runtime }: { runtime: Runtime } = $props();

  $effect(() => library.connect());
</script>

{#if session.profile}
  {#if runtime === 'android'}<AndroidScan />{:else}<DesktopScan />{/if}
{:else if session.status === 'signed-out'}
  <section class="panel grid justify-items-start gap-4">
    <h2>Encuentra los juegos de este dispositivo</h2>
    <p>Entra para comparar lo que tienes instalado con tu biblioteca.</p>
    <a class="btn" href="#/perfil">Entrar o crear cuenta</a>
  </section>
{:else if session.status === 'error'}
  <p role="alert">{session.error}</p>
{:else}
  <p class="text-muted" role="status">Abriendo tu cuenta…</p>
{/if}

<UpdateCenter {runtime} />
