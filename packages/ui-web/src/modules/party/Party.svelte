<script lang="ts">
  import type { BuiltinSlug } from '@gamebox/core/constants';
  import SoundButton from '../../lib/components/SoundButton.svelte';
  import ToolHeader from '../../lib/components/ToolHeader.svelte';
  import { preferences } from '../../lib/preferences.svelte.ts';
  import { session } from '../../lib/session.svelte.ts';
  import { PARTY } from '../../lib/toolbox.ts';
  import { isUnderAge, type Company } from './choices.ts';
  import LocalParty from './LocalParty.svelte';
  import { packs } from './packs.svelte.ts';

  const { game, roomId }: { game: BuiltinSlug; roomId: string | null } = $props();

  let isSharing = $state(false);
  const company = $derived<Company>({
    parentalFilter: preferences.parentalFilter,
    hasMinors: isUnderAge(session.profile),
  });

  $effect(() => packs.connect());
  $effect(() => {
    if (session.profile) void packs.refresh();
  });
</script>

<ToolHeader title={PARTY[game].label} area="fiesta">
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

{#if isSharing}
  {#await import('../../lib/live/LiveDoor.svelte') then { default: LiveDoor }}
    <LiveDoor {game} onclose={() => (isSharing = false)} />
  {/await}
{/if}
