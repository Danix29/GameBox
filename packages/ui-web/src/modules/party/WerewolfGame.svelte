<script lang="ts">
  import { alive, canChoose, werewolfSecret, type Werewolf } from '@gamebox/core/party/werewolf';
  import type { PackCard } from '@gamebox/core/party/types';
  import type { Board } from '../../lib/board.svelte.ts';
  import Switch from '../../lib/components/Switch.svelte';
  import type { WolfAction } from './logic.ts';
  import Outcome from './Outcome.svelte';
  import PassPhone from './PassPhone.svelte';
  import { CALLS, ROLES } from './roles.ts';
  import WolfCard from './WolfCard.svelte';

  const {
    board,
    stories,
    onagain,
  }: {
    board: Board<Werewolf, WolfAction>;
    /** What happened to whoever died, to read aloud. */
    stories: readonly PackCard[];
    onagain?: (() => void) | undefined;
  } = $props();

  const match = $derived(board.state);
  const nameOf = (id: string | null) => match.players.find((player) => player.id === id)?.name ?? '';
  const standing = $derived(alive(match));
  const watched = $derived(match.players.find(({ id }) => id === match.watchedId));
  const story = $derived(stories.length > 0 ? stories[(match.night * 7 + match.fallenIds.length) % stories.length] : undefined);

  let heals = $state(false);
  let poisonId = $state<string | null>(null);
  let lynchId = $state<string | null>(null);
</script>

{#if match.phase === 'cards'}
  {const player = $derived(match.players[match.seen])}
  {#if player}
    {#key player.id}
      <PassPhone name={player.name} progress="{match.seen + 1} de {match.players.length}" ondone={() => board.play({ type: 'seen' })}>
        <WolfCard secret={werewolfSecret(match, player.id)} {nameOf} />
      </PassPhone>
    {/key}
  {/if}
{:else if match.phase === 'over'}
  <Outcome title={match.winner === 'wolves' ? 'Ganan los lobos' : 'Gana el pueblo'} againLabel="Otra partida" {onagain}>
    <ul class="grid gap-1">
      {#each match.players as { id, name, role } (id)}<li><strong>{name}</strong>, {ROLES[role].name.toLowerCase()}</li>{/each}
    </ul>
  </Outcome>
{:else}
  <section class="mx-auto grid max-w-xl gap-5">
    <header class={['sky', { 'is-day': match.phase !== 'night' }]}>
      <p class="font-semibold">{match.phase === 'night' ? `Noche ${match.night}` : match.phase === 'dawn' ? 'Amanece' : `Día ${match.night}`}</p>
      <h2 class="text-2xl">
        {#if match.phase === 'night' && match.step}
          {CALLS[match.step]}
        {:else if match.phase === 'dawn'}
          {match.fallenIds.length === 0 ? 'Esta noche no ha muerto nadie.' : `Ha muerto ${match.fallenIds.map(nameOf).join(' y ')}.`}
        {:else}
          El pueblo habla y vota a quién echar.
        {/if}
      </h2>
      {#if match.phase === 'dawn' && match.fallenIds.length > 0 && story}<p>{story.text}</p>{/if}
    </header>
    <p class="hint">Esta pantalla es solo para quien narra.</p>

    {#if match.phase === 'dawn'}
      <button type="button" class="btn min-h-14 text-lg" onclick={() => board.play({ type: 'wake' })}>Seguir</button>
    {:else if match.phase === 'day'}
      <div class="grid gap-2 sm:grid-cols-2" role="group" aria-label="A quién echa el pueblo">
        {#each standing as { id, name } (id)}
          <button type="button" class="person" aria-pressed={lynchId === id} onclick={() => (lynchId = lynchId === id ? null : id)}>{name}</button>
        {/each}
      </div>
      <button
        type="button"
        class="btn min-h-14 text-lg"
        onclick={() => {
          board.play({ type: 'lynch', playerId: lynchId });
          lynchId = null;
        }}
      >
        {lynchId === null ? 'No echar a nadie' : `Echar a ${nameOf(lynchId)}`}
      </button>
    {:else if match.step === 'witch'}
      <div class="panel grid gap-4">
        <p>
          {match.victimId === null ? 'Los lobos no han elegido a nadie.' : `Víctima de los lobos: ${nameOf(match.victimId)}.`}
        </p>
        {#if match.hasHeal && match.victimId !== null}
          <Switch label="Usar la poción que salva" checked={heals} onchange={(checked) => (heals = checked)} />
        {/if}
        {#if match.hasPoison}
          <label class="field">
            Usar la poción que mata
            <select class="input" bind:value={poisonId}>
              <option value={null}>No usarla</option>
              {#each standing as { id, name } (id)}<option value={id}>{name}</option>{/each}
            </select>
          </label>
        {/if}
        <button
          type="button"
          class="btn min-h-14 text-lg"
          onclick={() => {
            board.play({ type: 'witch', heals, poisonId });
            [heals, poisonId] = [false, null];
          }}
        >
          La bruja cierra los ojos
        </button>
      </div>
    {:else if watched}
      <div class="panel grid gap-4 text-center">
        <p class="text-lg">Dile a la vidente con un gesto:</p>
        <p class="font-display text-3xl font-semibold">{watched.name} {watched.role === 'wolf' ? 'es lobo' : 'no es lobo'}</p>
        <button type="button" class="btn min-h-14 text-lg" onclick={() => board.play({ type: 'wake' })}>La vidente cierra los ojos</button>
      </div>
    {:else}
      <div class="grid gap-2 sm:grid-cols-2" role="group" aria-label="A quién señala">
        {#each standing as { id, name } (id)}
          <button type="button" class="person" disabled={!canChoose(match, id)} onclick={() => board.play({ type: 'choose', playerId: id })}>{name}</button>
        {/each}
      </div>
    {/if}

    <details class="panel">
      <summary class="cursor-pointer font-semibold">Quién es quién</summary>
      <ul class="mt-3 grid gap-1">
        {#each match.players as { id, name, role, isAlive } (id)}
          <li class={{ 'line-through opacity-60': !isAlive }}>{name}, {ROLES[role].name.toLowerCase()}</li>
        {/each}
      </ul>
    </details>
  </section>
{/if}

<style>
  .sky {
    display: grid;
    gap: 0.5rem;
    padding: 1.5rem;
    border: 2px solid var(--line);
    border-radius: 1.75rem;
    background: #14173a;
    color: #f1f3ff;
    text-align: center;
  }

  :global([data-theme='oled']) .sky:not(.is-day) {
    background: #000000;
  }

  .sky.is-day {
    border-color: var(--yellow);
    background: var(--yellow);
    color: #1b1f4b;
  }

  .person {
    min-height: 3.5rem;
    padding-inline: 1rem;
    border: 2px solid var(--line);
    border-radius: 0.875rem;
    background: var(--surface);
    font-family: var(--font-display);
    font-size: 1.125rem;
    font-weight: 600;
    overflow-wrap: anywhere;
    cursor: pointer;
  }

  .person:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .person[aria-pressed='true'] {
    border-color: var(--red);
    background: var(--red);
    color: #ffffff;
  }
</style>
