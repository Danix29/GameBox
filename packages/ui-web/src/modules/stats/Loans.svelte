<script lang="ts">
  import { isOpenBorrow, type BorrowRequest } from '@gamebox/core';
  import { activity } from '../../lib/activity.svelte.ts';
  import LoanCard from './LoanCard.svelte';

  const loans = $derived(activity.loans ?? []);
  const lent = $derived(loans.filter((loan) => isOpenBorrow(loan) && loan.is_lender));
  const borrowed = $derived(loans.filter((loan) => isOpenBorrow(loan) && !loan.is_lender));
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
    <section class="grid gap-3" aria-labelledby="lent-title">
      <h2 id="lent-title">Tus juegos</h2>
      {#if lent.length > 0}{@render list(lent)}{:else}<p class="text-muted">Nadie te ha pedido nada ahora.</p>{/if}
    </section>
    <section class="grid gap-3" aria-labelledby="borrowed-title">
      <h2 id="borrowed-title">Los que has pedido</h2>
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
