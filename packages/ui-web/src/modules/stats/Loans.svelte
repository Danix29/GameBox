<script lang="ts">
  import Fold from '../../lib/components/Fold.svelte';
  import { daysUntilDue, isOpenBorrow, type BorrowRequest } from '@gamebox/core';
  import { activity } from '../../lib/activity.svelte.ts';
  import { countLabel } from '../../lib/labels.ts';
  import { toLocalInput } from '../../lib/dates.ts';
  import LoanCard from './LoanCard.svelte';
  import { gameHash } from '../../lib/game-link.ts';
  import { library } from '../../lib/library.svelte.ts';

  const loans = $derived(activity.loans ?? []);
  const today = toLocalInput(new Date()).slice(0, 10);
  const isLate = ({ status, due_date }: BorrowRequest) =>
    status === 'handed_over' && due_date !== null && daysUntilDue(due_date, today) < 0;
  /** What has to come back first goes first, and what has no date goes last. */
  const open = $derived(
    loans.filter(isOpenBorrow).sort((a, b) => {
      const [one, other] = [a.due_date ?? '9', b.due_date ?? '9'];
      return one < other ? -1 : Number(one > other);
    }),
  );
  const lent = $derived(open.filter((loan) => loan.is_lender));
  const borrowed = $derived(open.filter((loan) => !loan.is_lender));
  const late = $derived(open.filter(isLate));
  const handedOver = $derived(new Set(lent.flatMap(({ status, game }) => (status === 'handed_over' && game ? [game.id] : []))));
  /** Lent by hand, to someone who may not even use GameBox. */
  const byHand = $derived(
    (library.items ?? []).flatMap((item) => {
      const game = library.catalog.games.get(item.game_id);
      return item.status === 'lent_out' && item.deleted_at === null && game ? [{ item, game }] : [];
    }).filter(({ item }) => !handedOver.has(item.game_id)),
  );
  const closed = $derived(loans.filter((loan) => !isOpenBorrow(loan)));
</script>

{#snippet list(items: readonly BorrowRequest[])}
  <ul class="grid gap-3 lg:grid-cols-2 lg:items-start">
    {#each items as loan (loan.id)}<li><LoanCard {loan} /></li>{/each}
  </ul>
{/snippet}

{#if activity.loans === null}
  <p class="text-muted" role="status">Abriendo tus préstamos…</p>
{:else if loans.length === 0 && byHand.length === 0}
  <div class="panel grid max-w-xl justify-items-start gap-3">
    <h2>Nadie debe nada a nadie</h2>
    <p>
      Abre un juego de la biblioteca de una amistad y pulsa «Pedir prestado». Cuando te pidan uno a ti,
      lo verás aquí.
    </p>
    <a class="btn" href="#/biblioteca">Ver bibliotecas</a>
  </div>
{:else}
  <div class="grid gap-6">
    {#if late.length > 0}
      <p class="notice-box font-semibold" role="status">
        {countLabel(late.length, 'préstamo ha pasado', 'préstamos han pasado')} de su fecha.
      </p>
    {/if}
    <section class="grid gap-3" aria-labelledby="lent-title">
      <h2 id="lent-title">Tus juegos{lent.length > 0 ? ` (${lent.length})` : ''}</h2>
      {#if lent.length > 0}{@render list(lent)}{:else}<p class="text-muted">Nadie te ha pedido nada ahora.</p>{/if}
    </section>
    {#if byHand.length > 0}
      <section class="grid gap-3" aria-labelledby="by-hand-title">
        <h2 id="by-hand-title">Prestados desde la biblioteca ({byHand.length})</h2>
        <ul class="grid gap-2 lg:grid-cols-2">
          {#each byHand as { item, game } (item.id)}
            <li class="panel flex flex-wrap items-center justify-between gap-3 py-3">
              <span class="min-w-0 break-words">
                <strong>{game.title}</strong>{#if item.lent_to_name}, a {item.lent_to_name}{/if}
              </span>
              <a class="btn btn-quiet" href={gameHash(game.id)}>Abrir ficha</a>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
    <section class="grid gap-3" aria-labelledby="borrowed-title">
      <h2 id="borrowed-title">Los que has pedido{borrowed.length > 0 ? ` (${borrowed.length})` : ''}</h2>
      {#if borrowed.length > 0}{@render list(borrowed)}{:else}<p class="text-muted">No tienes ninguno pedido.</p>{/if}
    </section>
    {#if closed.length > 0}
      <Fold label="Terminados ({closed.length})">
        <div class="mt-3">{@render list(closed)}</div>
      </Fold>
    {/if}
  </div>
{/if}
