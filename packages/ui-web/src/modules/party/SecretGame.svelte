<script lang="ts">
  import { judgeSecretRound, nextToAct, type SecretRound } from '@gamebox/core/party/secret-round';
  import type { Secret } from '@gamebox/core/party/secrets';
  import type { Board } from '../../lib/board.svelte.ts';
  import HoldToSee from './HoldToSee.svelte';
  import type { SecretAction } from './logic.ts';
  import Outcome from './Outcome.svelte';
  import PassPhone from './PassPhone.svelte';
  import Timer from './Timer.svelte';

  const {
    board,
    isSpy,
    me,
    secretOf,
    secrets,
    places,
    onagain,
  }: {
    board: Board<SecretRound, SecretAction>;
    /** Spy instead of Impostor. */
    isSpy: boolean;
    /** Null with a single phone, which goes round. */
    me: string | null;
    secretOf: (playerId: string) => Secret | null;
    /** Everybody's, for the end. Null while the server keeps them. */
    secrets: Readonly<Record<string, Secret>> | null;
    places: readonly string[];
    onagain?: (() => void) | undefined;
  } = $props();

  const round = $derived(board.state);
  const turn = $derived(nextToAct(round));
  const culprit = $derived(isSpy ? 'espía' : 'impostor');
  const nameOf = (id: string | null) => round.players.find((player) => player.id === id)?.name ?? '';
  const waiting = $derived(
    round.players.filter(({ id }) => (round.phase === 'cards' ? !round.seen.includes(id) : round.votes[id] === undefined)),
  );
  const culpritIds = $derived(
    Object.entries(secrets ?? {}).filter(([, secret]) => 'role' in secret && (secret.role === 'impostor' || secret.role === 'spy')).map(([id]) => id),
  );
  const answer = $derived.by(() => {
    for (const secret of Object.values(secrets ?? {})) {
      if ('word' in secret) return secret.word;
      if ('place' in secret) return secret.place;
    }
    return '';
  });
  const isCrewWinner = $derived(judgeSecretRound(round, culpritIds) === 'crew');
  let isGuessing = $state(false);
</script>

{#snippet secretCard(secret: Secret | null)}
  {#if secret?.game === 'impostor' && secret.role === 'crew'}
    <span class="font-semibold">La palabra es</span>
    <strong class="font-display text-4xl leading-tight">{secret.word}</strong>
  {:else if secret?.game === 'impostor' && secret.role === 'impostor'}
    <strong class="font-display text-4xl leading-tight">Eres el impostor</strong>
    <span>{secret.hint ? `Tu pista: ${secret.hint}` : 'Disimula: los demás saben la palabra y tú no.'}</span>
  {:else if secret?.game === 'espia' && secret.role === 'guest'}
    <span class="font-semibold">Estáis en</span>
    <strong class="font-display text-4xl leading-tight">{secret.place}</strong>
    {#if secret.job}<span>Tu papel: {secret.job}</span>{/if}
  {:else if secret?.game === 'espia' && secret.role === 'spy'}
    <strong class="font-display text-4xl leading-tight">Eres el espía</strong>
    <span>Descubre dónde estáis sin que se note.</span>
  {:else}
    <span class="font-display text-xl">En esta ronda miras. Entrarás en la siguiente.</span>
  {/if}
{/snippet}

{#snippet voteFor(voterId: string)}
  <div class="grid gap-2 sm:grid-cols-2" role="group" aria-label="A quién acusas">
    {#each round.players.filter(({ id }) => id !== voterId) as { id, name } (id)}
      <button type="button" class="btn btn-quiet justify-start" onclick={() => board.play({ type: 'vote', playerId: voterId, targetId: id })}>
        <span class="min-w-0 truncate">{name}</span>
      </button>
    {/each}
  </div>
{/snippet}

{#if round.phase === 'cards'}
  {#if me === null}
    {#if turn}
      {#key turn.id}
        <PassPhone name={turn.name} progress="{round.seen.length + 1} de {round.players.length}" ondone={() => board.play({ type: 'seen', playerId: turn.id })}>
          {@render secretCard(secretOf(turn.id))}
        </PassPhone>
      {/key}
    {/if}
  {:else}
    <section class="mx-auto grid max-w-md gap-4">
      <h2 class="text-center">Mira tu carta sin que nadie la vea</h2>
      <HoldToSee onseen={() => board.play({ type: 'seen', playerId: me })}>{@render secretCard(secretOf(me))}</HoldToSee>
      <p class="text-center text-muted" role="status">Falta que mire: {waiting.map(({ name }) => name).join(', ')}</p>
    </section>
  {/if}
{:else if round.phase === 'talk'}
  <section class="mx-auto grid max-w-xl gap-5">
    <Timer timer={round.timer} />
    <div class="panel grid gap-2 text-center">
      <h2 class="text-3xl break-words">Empieza {nameOf(round.starterId)}</h2>
      <p>
        {isSpy
          ? 'Preguntaos por turnos sobre el sitio. Las respuestas claras ayudan al espía; las raras os delatan.'
          : 'Por turnos, cada persona dice una palabra relacionada. Ni tan clara que ayude al impostor, ni tan rara que sospechen.'}
      </p>
    </div>
    {#if me !== null}<HoldToSee label="Ver tu carta otra vez">{@render secretCard(secretOf(me))}</HoldToSee>{/if}
    <div class="grid gap-3 sm:grid-cols-2">
      <button type="button" class="btn min-h-14 text-lg" onclick={() => board.play({ type: 'open_vote' })}>Votar</button>
      <button type="button" class="btn btn-quiet min-h-14" onclick={() => (isGuessing = !isGuessing)}>El {culprit} quiere adivinar</button>
    </div>
    {#if isGuessing}
      <div class="panel grid gap-3" role="group" aria-label="¿Ha acertado?">
        <p>El {culprit} se descubre y dice {isSpy ? 'el sitio' : 'la palabra'}. ¿Ha acertado?</p>
        <div class="flex gap-3">
          <button type="button" class="btn" onclick={() => board.play({ type: 'guess', isRight: true })}>Sí, acierta</button>
          <button type="button" class="btn btn-quiet" onclick={() => board.play({ type: 'guess', isRight: false })}>No</button>
        </div>
      </div>
    {/if}
    {#if places.length > 0}
      <details class="panel">
        <summary class="cursor-pointer font-semibold">Sitios posibles ({places.length})</summary>
        <ul class="mt-3 grid gap-1 sm:grid-cols-2">{#each places as place (place)}<li class="break-words">{place}</li>{/each}</ul>
      </details>
    {/if}
  </section>
{:else if round.phase === 'vote'}
  <section class="mx-auto grid max-w-xl gap-4">
    {#if me === null && turn}
      {#key turn.id}
        <div class="text-center">
          <p class="font-semibold">Vota en secreto</p>
          <h2 class="text-4xl break-words">{turn.name}</h2>
          <p class="hint mt-1">¿Quién es el {culprit}?</p>
        </div>
        {@render voteFor(turn.id)}
      {/key}
    {:else if me !== null && round.players.some(({ id }) => id === me)}
      <h2 class="text-center">¿Quién es el {culprit}?</h2>
      {#if round.votes[me] === undefined}
        {@render voteFor(me)}
      {:else}
        <p class="text-center">Has votado a {nameOf(round.votes[me])}.</p>
      {/if}
      <p class="text-center text-muted" role="status">Falta que vote: {waiting.map(({ name }) => name).join(', ')}</p>
    {:else}
      <p role="status">Están votando…</p>
    {/if}
  </section>
{:else if secrets === null}
  <p class="text-center text-muted" role="status">Destapando las cartas…</p>
{:else}
  <Outcome title={isCrewWinner ? `¡Pillado!` : `Gana el ${culprit}`} {onagain}>
    <p class="text-lg">
      {culpritIds.length === 1 ? `El ${culprit} era` : 'Los impostores eran'}
      <strong>{culpritIds.map(nameOf).join(' y ')}</strong>
    </p>
    <p class="text-lg">{isSpy ? 'Estabais en' : 'La palabra era'} <strong>{answer}</strong></p>
    <p>
      {#if round.guessedRight !== null}
        Intentó adivinar y {round.guessedRight ? 'acertó' : 'falló'}.
      {:else if round.accusedId === null}
        La votación acabó en empate y nadie fue acusado.
      {:else}
        Acusasteis a {nameOf(round.accusedId)}.
      {/if}
    </p>
  </Outcome>
{/if}
