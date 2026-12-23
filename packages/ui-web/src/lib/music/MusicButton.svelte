<script lang="ts">
  import { Action } from '../action.svelte.ts';
  import Icon from '../components/Icon.svelte';
  import { session } from '../session.svelte.ts';
  import { player, type MusicGame } from './player.svelte.ts';

  const { game, look = 'btn-quiet', isShort = false }: { game: MusicGame; look?: string; isShort?: boolean } =
    $props();

  const action = new Action();
  const isPlaying = $derived(player.isOpen && player.game?.id === game.id);

  const toggle = () =>
    action.run(async () => {
      if (isPlaying) player.close();
      else await (await import('./playlists.ts')).startMusic(game);
    });
</script>

<!-- The lists and the search need an account. -->
{#if session.myId}
  <button
    type="button"
    class="btn {look}"
    disabled={action.busy}
    aria-label="{isPlaying ? 'Quitar música' : 'Poner música'} de {game.title}"
    onclick={toggle}
  >
    <Icon name={isPlaying ? 'pause' : 'music'} size={18} />
    <span class={{ 'max-md:sr-only': isShort }}>
      {#if action.busy}Buscando…{:else if isShort}Música{:else}{isPlaying ? 'Quitar música' : 'Poner música'}{/if}
    </span>
  </button>
  {#if action.error}<p class="basis-full" role="alert">{action.error}</p>{/if}
{/if}
