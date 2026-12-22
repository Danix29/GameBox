<script lang="ts">
  import type { WhoAmI } from '@gamebox/core/party/who-am-i';
  import type { Board } from '../../lib/board.svelte.ts';
  import HoldToSee from './HoldToSee.svelte';
  import type { WhoAction } from './logic.ts';
  import Outcome from './Outcome.svelte';
  import PassPhone from './PassPhone.svelte';

  const {
    board,
    me,
    characters,
    onagain,
  }: {
    board: Board<WhoAmI, WhoAction>;
    me: string | null;
    /** Those I may see: in a room, everyone but me. */
    characters: Readonly<Record<string, string>>;
    onagain?: (() => void) | undefined;
  } = $props();

  const match = $derived(board.state);
  const current = $derived(match.players[match.turn]);
  const others = $derived(match.players.filter(({ id }) => id !== me));
</script>

{#snippet table(ids: readonly { id: string; name: string }[])}
  <dl class="grid gap-2">
    {#each ids as { id, name } (id)}
      <div class="panel flex flex-wrap items-baseline justify-between gap-x-4 py-2.5">
        <dt class="min-w-0 break-words">{name}{match.solved.includes(id) ? ', adivinado' : ''}</dt>
        <dd class="font-display text-xl font-semibold break-words">{characters[id] ?? '¿?'}</dd>
      </div>
    {/each}
  </dl>
{/snippet}

{#if match.phase === 'look' && current}
  {#key current.id}
    <PassPhone
      name="todos menos {current.name}"
      progress="{match.turn + 1} de {match.players.length}. {current.name}, no mires."
      label="Ver quién es {current.name}"
      doneLabel="Todos lo han visto"
      ondone={() => board.play({ type: 'seen' })}
    >
      <span class="font-semibold">{current.name} es</span>
      <strong class="font-display text-4xl leading-tight">{characters[current.id]}</strong>
    </PassPhone>
  {/key}
{:else if match.phase === 'ask' && current}
  {const isMe = $derived(current.id === me)}
  <section class="mx-auto grid max-w-xl gap-5">
    <div class="rounded-3xl bg-(--purple) p-6 text-center text-white" role="status">
      <p class="font-semibold">Pregunta</p>
      <h2 class="text-4xl break-words">{isMe ? 'Te toca a ti' : current.name}</h2>
      <p class="mt-2">Solo vale responder sí o no. Con un no, pasa el turno.</p>
    </div>
    <div class="grid gap-3 sm:grid-cols-2">
      <button type="button" class="btn btn-quiet min-h-14 text-lg" onclick={() => board.play({ type: 'pass' })}>No, siguiente</button>
      <button type="button" class="btn min-h-14 text-lg [--face:var(--green)]" onclick={() => board.play({ type: 'solve' })}>¡Lo ha adivinado!</button>
    </div>
    {#if me === null}
      {#key current.id}
        <HoldToSee label="Recordar quién es {current.name}">
          <strong class="font-display text-4xl leading-tight">{characters[current.id]}</strong>
        </HoldToSee>
      {/key}
    {:else}
      <h3>Los demás son</h3>
      {@render table(others)}
    {/if}
    <button type="button" class="btn btn-quiet justify-self-center" onclick={() => board.play({ type: 'finish' })}>Terminar y ver a todos</button>
  </section>
{:else}
  {const first = $derived(match.players.find(({ id }) => id === match.solved[0]))}
  <Outcome title={first ? `Gana ${first.name}` : 'Fin de la partida'} {onagain} />
  <div class="mx-auto mt-5 max-w-xl">{@render table(match.players)}</div>
{/if}
