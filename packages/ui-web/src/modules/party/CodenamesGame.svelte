<script lang="ts">
  import { wordsLeft, type CodenamesBoard } from '@gamebox/core/party/codenames';
  import type { CodenamesColor, CodenamesTeam } from '@gamebox/core/party/secrets';
  import { Action } from '../../lib/action.svelte.ts';
  import type { Board } from '../../lib/board.svelte.ts';
  import Chip from '../../lib/components/Chip.svelte';
  import { effects } from '../../lib/effects.svelte.ts';
  import type { BoardAction } from './logic.ts';
  import Outcome from './Outcome.svelte';

  const TEAMS: Readonly<Record<CodenamesTeam, string>> = { red: 'rojo', blue: 'azul' };
  const KINDS: Readonly<Record<CodenamesColor, string>> = { red: 'rojo', blue: 'azul', neutral: 'neutral', assassin: 'asesino' };

  const {
    board,
    role,
    team,
    key: secretKey,
    people,
    reveal,
    onagain,
  }: {
    board: Board<CodenamesBoard, BoardAction>;
    /** `both`: one phone for everyone. `watch`: in the room but not in this round. */
    role: 'both' | 'spymaster' | 'agent' | 'watch';
    team: CodenamesTeam | null;
    /** The colors of the words. Null for those who must guess them. */
    key: readonly CodenamesColor[] | null;
    people: Readonly<Record<CodenamesTeam, readonly string[]>>;
    /** In a room only the server knows the color. */
    reveal: (index: number) => Promise<CodenamesColor>;
    onagain?: (() => void) | undefined;
  } = $props();

  const match = $derived(board.state);
  const revealing = new Action();
  let isLooking = $state(false);
  let clue = $state('');
  let number = $state(1);
  let picked = $state<number | null>(null);

  const isMyTeam = $derived(role === 'both' || team === match.turn);
  const canGuess = $derived(match.winner === null && match.clue !== null && isMyTeam && (role === 'both' ? !isLooking : role === 'agent'));
  const canGiveClue = $derived(match.winner === null && match.clue === null && isMyTeam && (role === 'both' ? isLooking : role === 'spymaster'));
  const showsKey = $derived(secretKey !== null && (role === 'spymaster' || isLooking || match.winner !== null));

  function giveClue(event: SubmitEvent) {
    event.preventDefault();
    if (clue.trim() === '') return;
    board.play({ type: 'clue', text: clue.trim(), count: number });
    [clue, number, isLooking] = ['', 1, false];
  }

  const touch = (index: number) =>
    void revealing.run(async () => {
      const color = await reveal(index);
      effects.play(color === match.turn ? 'yes' : color === 'assassin' ? 'veto' : 'no');
      board.play({ type: 'reveal', index, color });
      picked = null;
    });
</script>

{#if match.winner !== null}
  <div class="mb-5">
    <Outcome title="Gana el equipo {TEAMS[match.winner]}" color="var(--{match.winner})" ink="#ffffff" {onagain}>
      {#if match.hitAssassin}<p>El otro equipo tocó al asesino.</p>{/if}
    </Outcome>
  </div>
{/if}

<div class="mb-3 grid grid-cols-2 gap-2">
  {#each ['red', 'blue'] as const as side (side)}
    <div class={['side', { 'is-on': match.turn === side && match.winner === null }]} style:--team="var(--{side})">
      <span class="text-lg font-semibold">Equipo {TEAMS[side]}</span>
      <strong class="text-3xl leading-none">{wordsLeft(match, side)}</strong>
      <span class="col-span-2 text-sm break-words">{people[side].join(', ')}</span>
    </div>
  {/each}
</div>

{#if match.winner === null}
  <p class="mb-3 text-center text-lg" role="status">
    {#if match.clue}
      Pista del equipo {TEAMS[match.turn]}: <strong class="text-2xl">{match.clue.text}, {match.clue.count}</strong>
      <span class="hint block">{match.guessesLeft > 9 ? 'Podéis tocar las que queráis.' : `Podéis tocar ${match.guessesLeft} más.`}</span>
    {:else}
      Quien da las pistas del equipo {TEAMS[match.turn]} está pensando.
    {/if}
  </p>
{/if}

{#if revealing.error}<p class="mb-3 text-danger" role="alert">{revealing.error}</p>{/if}

<div class="board" aria-label="Palabras">
  {#each match.words as word, index (index)}
    {const color = $derived(match.revealed[index] ?? (showsKey ? secretKey?.[index] : undefined))}
    <button
      type="button"
      class={['word', { 'is-done': match.revealed[index] != null, 'is-key': match.revealed[index] == null && showsKey, 'is-picked': picked === index }]}
      data-color={color}
      aria-label="{word}{color ? `, ${KINDS[color]}` : ''}{match.revealed[index] != null ? ', destapada' : ''}"
      disabled={!canGuess || match.revealed[index] != null || revealing.busy}
      onclick={() => (picked = picked === index ? null : index)}
    >
      {word}
    </button>
  {/each}
</div>

<div class="mt-4 grid gap-4">
  {#if canGuess}
    <div class="flex flex-wrap items-center justify-center gap-3">
      <!-- Touching the assassin by accident would end the game. -->
      <button type="button" class="btn min-h-14 text-lg" disabled={picked === null || revealing.busy} onclick={() => picked !== null && touch(picked)}>
        {picked === null ? 'Elige una palabra' : `Destapar ${match.words[picked]}`}
      </button>
      <button type="button" class="btn btn-quiet min-h-14" onclick={() => board.play({ type: 'pass' })}>Pasar turno</button>
    </div>
  {/if}
  {#if role === 'both' && match.winner === null}
    <button type="button" class="btn btn-quiet justify-self-center" aria-pressed={isLooking} onclick={() => (isLooking = !isLooking)}>
      {isLooking ? 'Tapar los colores' : 'Soy quien da las pistas: ver los colores'}
    </button>
  {/if}
  {#if canGiveClue}
    <form class="panel mx-auto grid w-full max-w-xl gap-4" onsubmit={giveClue}>
      <label class="field">
        Tu pista, una sola palabra
        <input class="input" bind:value={clue} maxlength="40" autocomplete="off" required />
      </label>
      <div class="flex flex-wrap gap-2" role="group" aria-label="Para cuántas palabras">
        {#each { length: 10 }, value (value)}<Chip pressed={number === value} onclick={() => (number = value)}>{value}</Chip>{/each}
      </div>
      <button class="btn justify-self-start">Dar la pista</button>
    </form>
  {/if}
  {#if role === 'spymaster' && match.winner === null}
    <p class="text-center text-muted">Solo quienes dais pistas veis los colores. Que nadie mire tu pantalla.</p>
  {/if}
</div>

<style>
  .side {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.25rem 0.5rem;
    padding: 0.625rem 0.875rem;
    border-radius: var(--radius);
    box-shadow: inset 0.375rem 0 0 var(--team);
    background: var(--surface);
  }

  /* The other team stays readable: only its edge keeps the color. */
  .side.is-on {
    background: var(--team);
    color: #ffffff;
  }

  .board {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 0.25rem;
  }

  .word {
    min-height: 3.75rem;
    padding: 0.25rem 0.125rem;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--surface);
    font-size: clamp(0.625rem, 2.6vw, 1rem);
    font-weight: 700;
    line-height: 1.15;
    overflow-wrap: anywhere;
    hyphens: auto;
    cursor: pointer;
    transition: transform 140ms ease-out;
  }

  .word:disabled {
    cursor: default;
  }

  .word.is-picked {
    border-color: var(--ink);
    transform: scale(1.06);
  }

  .word.is-key {
    border-width: 4px;
  }

  .is-key[data-color='red'] {
    border-color: var(--red);
    border-style: solid;
  }

  .is-key[data-color='blue'] {
    border-color: var(--blue);
    border-style: dashed;
  }

  .is-key[data-color='assassin'] {
    border: 4px double var(--ink);
    background: color-mix(in srgb, var(--ink) 22%, var(--surface));
  }

  .is-done[data-color='red'] {
    background: var(--red);
    color: #ffffff;
  }

  .is-done[data-color='blue'] {
    background: var(--blue);
    color: #ffffff;
  }

  .is-done[data-color='neutral'] {
    background: var(--line);
    opacity: 0.7;
  }

  .is-done[data-color='assassin'] {
    background: var(--ink);
    color: var(--ground);
  }

  @media (min-width: 640px) {
    .board {
      gap: 0.5rem;
    }

    .word {
      min-height: 5rem;
      border-radius: var(--radius);
    }
  }
</style>
