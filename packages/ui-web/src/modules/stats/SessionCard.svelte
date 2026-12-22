<script lang="ts">
  import { normalizeTitle, type PlaySession, type SessionPlayer } from '@gamebox/core';
  import { Action } from '../../lib/action.svelte.ts';
  import ConfirmDialog from '../../lib/components/ConfirmDialog.svelte';
  import Cover from '../../lib/components/Cover.svelte';
  import { db } from '../../lib/db.ts';
  import { librarySync } from '../../lib/library-sync.svelte.ts';
  import { deletePlay, ratePlay } from '../../lib/plays-api.ts';
  import { discardPlay, isPendingPlay } from '../../lib/plays-db.ts';
  import { FUN_LABELS, WEIGHT_LABELS } from './labels.ts';
  import Rating from './Rating.svelte';
  import { formatMinutes } from './summary.ts';
  import { viewHash } from './view.ts';

  const {
    session,
    myId,
    isDetailed,
  }: { session: PlaySession; myId: string; isDetailed: boolean } = $props();

  const date = new Intl.DateTimeFormat('es', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

  let isDeleting = $state(false);
  let isRating = $state(false);
  const rating = new Action();

  const { game } = $derived(session);
  const title = $derived(game?.title ?? 'Un juego que no puedes ver');
  const isPending = $derived(isPendingPlay(session));
  const isAuthor = $derived(session.created_by_profile_id === myId);
  const mine = $derived(session.participants.find(({ profile_id }) => profile_id === myId));
  const players = $derived(
    session.participants.toSorted(
      (a, b) =>
        Number(b.is_winner) - Number(a.is_winner) || (a.rank ?? Infinity) - (b.rank ?? Infinity) || 0,
    ),
  );
  const outcome = $derived(
    session.is_coop
      ? [
          'Cooperativa',
          session.coop_won === null ? '' : session.coop_won ? 'ganada' : 'perdida',
          session.difficulty_level ? `(${session.difficulty_level})` : '',
        ]
          .filter(Boolean)
          .join(' ')
      : '',
  );
  const facts = $derived(
    [
      date.format(new Date(session.played_at)),
      session.duration_actual_min !== null && formatMinutes(session.duration_actual_min),
      outcome,
    ].filter(Boolean),
  );

  function describe({ score, faction_or_role, elo_before, elo_after }: SessionPlayer): string {
    const delta = elo_before !== null && elo_after !== null ? elo_after - elo_before : null;
    return [
      score !== null && `${score.toLocaleString('es')} puntos`,
      faction_or_role,
      isDetailed && delta !== null && `Elo ${delta.toLocaleString('es', { signDisplay: 'always' })}`,
    ]
      .filter(Boolean)
      .join(', ');
  }

  async function remove() {
    if (isPending && session.client_id) await discardPlay(db, session.client_id);
    else await deletePlay(session.id);
    await librarySync.request();
  }

  const rate = (fun: number | null, weight: number | null) =>
    rating.run(async () => {
      await ratePlay(session.id, fun, weight);
      await librarySync.request();
    });
</script>

<article class="panel card">
  <div class="text-[0.5rem]">
    <Cover game={{ title, normalized_title: normalizeTitle(title), cover_url: game?.cover_url ?? null }} />
  </div>
  <div class="grid min-w-0 content-start gap-2">
    <div>
      <h3 class="break-words">{title}</h3>
      <p class="hint">{facts.join(', ')}</p>
      {#if isPending}<p class="hint font-semibold">Se enviará cuando haya conexión</p>{/if}
    </div>
    <ul class="flex flex-wrap gap-1.5" aria-label="Quién jugó">
      {#each players as player (player.id)}
        <li class={['player', { winner: !session.is_coop && player.is_winner }]}>
          {player.name}{#if !session.is_coop && player.is_winner}<span class="sr-only"> (gana)</span>{/if}
          {#if describe(player)}<span class="opacity-80">{describe(player)}</span>{/if}
        </li>
      {/each}
    </ul>
    {#if session.notes}<p class="text-sm break-words whitespace-pre-line">{session.notes}</p>{/if}

    {#if isRating && mine}
      <div class="grid gap-3">
        <Rating legend="¿Te ha gustado?" labels={FUN_LABELS} value={mine.fun_rating}
          onchange={(fun) => void rate(fun, mine.perceived_weight)} />
        <Rating legend="¿Te ha parecido difícil?" labels={WEIGHT_LABELS} value={mine.perceived_weight}
          onchange={(weight) => void rate(mine.fun_rating, weight)} />
        {#if rating.error}<p class="text-danger" role="alert">{rating.error}</p>{/if}
      </div>
    {/if}
    {#if isAuthor || (mine && !isPending)}
      <div class="flex flex-wrap gap-x-4 text-sm font-semibold">
        {#if mine && !isPending}
          <button type="button" class="action" aria-expanded={isRating} onclick={() => (isRating = !isRating)}>
            {isRating ? 'Cerrar' : mine.fun_rating === null ? 'Valorar' : 'Mi opinión'}
          </button>
        {/if}
        {#if isAuthor}
          <a class="action" href={viewHash({ name: 'edit', id: session.id })}>Editar</a>
          <button type="button" class="action" onclick={() => (isDeleting = true)}>Borrar</button>
        {/if}
      </div>
    {/if}
  </div>
</article>

{#if isDeleting}
  <ConfirmDialog
    title="Borrar la partida"
    body={isPending
      ? 'Todavía no se ha enviado, así que desaparecerá del todo.'
      : 'Desaparecerá para todos los que jugaron y se recalculará el Elo.'}
    confirmLabel="Borrar partida"
    onconfirm={remove}
    onclose={() => (isDeleting = false)}
  />
{/if}

<style>
  .card {
    display: grid;
    grid-template-columns: 3.75rem minmax(0, 1fr);
    gap: 0.875rem;
    content-visibility: auto;
    contain-intrinsic-size: auto 10rem;
  }

  .player {
    max-width: 100%;
    padding: 0.125rem 0.625rem;
    border: 2px solid var(--line);
    border-radius: 999px;
    font-size: 0.875rem;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .winner {
    border-color: var(--yellow);
    background: var(--yellow);
    color: #1b1f4b;
  }

  .action {
    display: inline-flex;
    align-items: center;
    min-height: 2.5rem;
    text-decoration: underline;
    text-underline-offset: 4px;
    cursor: pointer;
  }
</style>
