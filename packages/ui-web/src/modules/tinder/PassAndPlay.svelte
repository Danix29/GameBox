<script lang="ts">
  import LocalTable from './LocalTable.svelte';
  import { gatherTable, readSavedGame } from './local-game.ts';
  import { LocalGame } from './pass-and-play.svelte.ts';
  import SoundButton from '../../lib/components/SoundButton.svelte';
  import { viewHash } from './view.ts';

  const { myId }: { myId: string } = $props();

  let missing = $state(0);

  async function open(): Promise<LocalGame | null> {
    const saved = await readSavedGame();
    if (!saved) return null;
    const table = await gatherTable(
      saved.libraries,
      saved.participants.map(({ id }) => id),
      myId,
      saved.filters.includeBuiltinParty,
    );
    missing = table.missingIds.length;
    return new LocalGame(saved, table.candidates);
  }
  const opening = open();
</script>

<header class="mb-4 flex items-center justify-between gap-3">
  <h1 class="text-2xl">Un solo móvil</h1>
  <SoundButton />
</header>

{#await opening}
  <p class="text-muted" role="status">Repartiendo las cartas…</p>
{:then game}
  {#if !game}
    <div class="panel grid max-w-xl justify-items-start gap-4">
      <p>No hay ninguna partida empezada en este dispositivo.</p>
      <a class="btn" href={viewHash({ name: 'new', mode: 'local' })}>Empezar una</a>
    </div>
  {:else}
    <LocalTable {game} {missing} />
  {/if}
{:catch}
  <p role="alert">
    No se han podido leer los juegos de este dispositivo. Sal del modo privado o libera espacio y recarga la
    página.
  </p>
{/await}
