<script lang="ts">
  import type { BuiltinSlug } from '@gamebox/core/constants';
  import { BUILTIN_PARTY_GAMES, builtinSlugOf } from '@gamebox/core/party/games';
  import LoadFailed from '../../lib/components/LoadFailed.svelte';
  import { keepAwake } from '../../lib/wake-lock.ts';
  import SoundButton from '../../lib/components/SoundButton.svelte';
  import ToolHeader from '../../lib/components/ToolHeader.svelte';
  import { isUnderAge } from '../../lib/players.ts';
  import { preferences } from '../../lib/preferences.svelte.ts';
  import { session } from '../../lib/session.svelte.ts';
  import { PARTY } from '../../lib/toolbox.ts';
  import type { Company } from './choices.ts';
  import LocalParty from './LocalParty.svelte';
  import { packs } from './packs.svelte.ts';

  const { game, roomId }: { game: BuiltinSlug; roomId: string | null } = $props();

  let isSharing = $state(false);
  const company = $derived<Company>({
    parentalFilter: preferences.parentalFilter,
    hasMinors: isUnderAge(session.profile),
  });

  const sheet = $derived(BUILTIN_PARTY_GAMES.find((known) => builtinSlugOf(known) === game) ?? null);
  let isMusicOpen = $state(false);

  $effect(() => packs.connect());
  $effect(keepAwake);
  $effect(() => {
    if (session.myId) void packs.refresh();
  });
</script>

<ToolHeader title={PARTY[game].label} area="fiesta" game={sheet}>
  <SoundButton />
  {#if roomId === null}
    <button type="button" class="btn btn-quiet" onclick={() => (isSharing = true)}>Jugar con varios móviles</button>
  {/if}
</ToolHeader>

{#if roomId === null}
  <LocalParty {game} {company} />
{:else}
  {#await import('./LiveParty.svelte') then { default: LiveParty }}
    {#key roomId}<LiveParty {game} {roomId} {company} />{/key}
  {:catch}
    <p role="alert">Para entrar en la sala hace falta conexión. Recarga la página cuando la tengas.</p>
  {/await}
{/if}

{#if sheet}
  <details class="mt-10 max-w-2xl border-t border-line pt-3" bind:open={isMusicOpen}>
    <summary class="w-fit cursor-pointer py-2 font-semibold">Banda sonora</summary>
    {#if isMusicOpen}
      {#await import('../../lib/music/Soundtrack.svelte') then { default: Soundtrack }}
        <Soundtrack game={sheet} />
      {:catch}
        <p role="alert">No se ha podido abrir la música. Comprueba la conexión.</p>
      {/await}
    {/if}
  </details>
{/if}

{#if isSharing}
  {#await import('../../lib/live/LiveDoor.svelte') then { default: LiveDoor }}
    <LiveDoor {game} onclose={() => (isSharing = false)} />
  {:catch}
    <LoadFailed onclose={() => (isSharing = false)} />
  {/await}
{/if}
