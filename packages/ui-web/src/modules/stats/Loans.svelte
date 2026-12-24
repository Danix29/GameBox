<script lang="ts">
  import { daysUntilDue, isOpenBorrow, type BorrowRequest } from '@gamebox/core';
  import { activity } from '../../lib/activity.svelte.ts';
  import { countLabel } from '../../lib/labels.ts';
  import { toLocalInput } from './form.ts';
  import LoanCard from './LoanCard.svelte';

  const loans = $derived(activity.loans ?? []);
  const today = toLocalInput(new Date()).slice(0, 10);
  const isLate = ({ status, due_date }: BorrowRequest) =>
    status === 'handed_over' && due_date !== null && daysUntilDue(due_date, today) < 0;
  /** What has to come back first goes first, and what has no date goes last. */
  const open = $derived(
    loans.filter(isOpenBorrow).sort((a, b) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9')),
  );
  const lent = $derived(open.filter((loan) => loan.is_lender));
  const borrowed = $derived(open.filter((loan) => !loan.is_lender));
  const late = $derived(open.filter(isLate));
  const closed = $derived(loans.filter((loan) => !isOpenBorrow(loan)));
</script>

{#snippet list(items: readonly BorrowRequest[])}
  <ul class="grid gap-3 lg:grid-cols-2 lg:items-start">
    {#each items as loan (loan.id)}<li><LoanCard {loan} /></li>{/each}
  </ul>
{/snippet}

{#if activity.loans === null}
  <p class="text-muted" role="status">Abriendo tus préstamos…</p>
{:else if loans.length === 0}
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
    <section class="grid gap-3" aria-labelledby="borrowed-title">
      <h2 id="borrowed-title">Los que has pedido{borrowed.length > 0 ? ` (${borrowed.length})` : ''}</h2>
      {#if borrowed.length > 0}{@render list(borrowed)}{:else}<p class="text-muted">No tienes ninguno pedido.</p>{/if}
    </section>
    {#if closed.length > 0}
      <details>
        <summary class="w-fit cursor-pointer py-1 font-semibold">Terminados ({closed.length})</summary>
        <div class="mt-3">{@render list(closed)}</div>
      </details>
    {/if}
  </div>
{/if}
