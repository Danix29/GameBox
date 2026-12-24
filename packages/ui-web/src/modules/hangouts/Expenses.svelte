<script lang="ts">
  import {
    computeBalances,
    formatEuros,
    personKey,
    simplifyDebts,
    type Expense,
    type PersonRef,
    type Transfer,
  } from '@gamebox/core/hangouts/expenses';
  import type { Hangouts } from '@gamebox/core/hangouts/plans';
  import Fold from '../../lib/components/Fold.svelte';
  import { formatDate } from '../../lib/formats.ts';
  import { share } from '../../lib/share.ts';
  import ConfirmDialog from '../../lib/components/ConfirmDialog.svelte';
  import Modal from '../../lib/components/Modal.svelte';
  import ExpenseForm from './ExpenseForm.svelte';
  import type { HangoutStore } from './store.svelte.ts';
  import { formatCsv } from '@gamebox/core';
  import { downloadText } from '../../lib/download.ts';
  import { runtime } from '../../lib/native/runtime.ts';
  import { toLocalInput } from '../../lib/dates.ts';

  const { store, crowd }: { store: HangoutStore; crowd: readonly PersonRef[] } = $props();

  type Row = Hangouts['expenses'][number];
  let editing = $state.raw<Row | 'new' | null>(null);
  let isDirty = $state(false);
  let deleting = $state.raw<Row | null>(null);
  let paying = $state.raw<Transfer | null>(null);
  const expenses = $derived(store.value?.expenses ?? []);
  const transfers = $derived(simplifyDebts(expenses));
  const balances = $derived(computeBalances(expenses).filter(({ cents }) => cents !== 0));
  const most = $derived(Math.max(1, ...balances.map(({ cents }) => Math.abs(cents))));

  const total = $derived(
    expenses.reduce((sum, { kind, amount_cents }) => sum + (kind === 'expense' ? amount_cents : 0), 0),
  );
  /** What each one has consumed, whoever put the money. */
  const spent = $derived.by(() => {
    const parts: Record<string, { name: string; cents: number }> = {};
    for (const { kind, shares } of expenses) {
      if (kind !== 'expense') continue;
      for (const part of shares) (parts[personKey(part)] ??= { name: part.name, cents: 0 }).cents += part.amount_cents;
    }
    return Object.entries(parts).sort(([, a], [, b]) => b.cents - a.cents);
  });
  const shareDebts = () =>
    void share({
      title: 'Cuentas',
      text: [
        `Gastos: ${formatEuros(total)}`,
        ...transfers.map(({ from, to, cents }) => `- ${from.name} paga ${formatEuros(cents)} a ${to.name}`),
      ].join('\n'),
    });

  /** With commas, as a spreadsheet in Spanish expects them. */
  const euros = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
  const download = () =>
    downloadText(
      'gamebox-gastos.csv',
      formatCsv([
        ['Fecha', 'Concepto', 'Euros', 'Pagó', 'Entre'],
        ...expenses.map(({ spent_at, kind, title, amount_cents, paid_by, shares }) => [
          toLocalInput(new Date(spent_at)).slice(0, 10),
          kind === 'payment' ? 'Pago' : title,
          euros(amount_cents),
          paid_by.name,
          shares.map(({ name, amount_cents: cents }) => `${name}: ${euros(cents)}`).join(', '),
        ]),
      ]),
      'text/csv',
    );

  const pay = ({ from, to, cents }: Transfer): Expense => ({
    id: crypto.randomUUID(),
    title: 'Pago',
    category: 'hangout',
    kind: 'payment',
    amount_cents: cents,
    paid_by: from,
    split: 'custom',
    shares: [{ ...to, amount_cents: cents, settled_at: null }],
    spent_at: new Date().toISOString(),
  });
</script>

<div class="grid gap-5 lg:grid-cols-2 lg:items-start">
  <section class="grid gap-3" aria-labelledby="debts">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2 id="debts">Quién paga a quién</h2>
      {#if transfers.length > 0}<button type="button" class="btn btn-quiet" onclick={shareDebts}>Compartir</button>{/if}
    </div>
    {#if transfers.length === 0}
      <p class="panel">{expenses.length === 0 ? 'Apunta el primer gasto y aquí saldrán las cuentas.' : 'Estáis en paz: nadie debe nada.'}</p>
    {:else}
      <ul class="grid gap-2">
        {#each transfers as transfer (`${personKey(transfer.from)}>${personKey(transfer.to)}`)}
          <li class="debt">
            <span class="min-w-0 flex-1 basis-40 break-words"><strong>{transfer.from.name}</strong> paga a <strong>{transfer.to.name}</strong></span>
            <strong class="text-2xl tabular-nums">{formatEuros(transfer.cents)}</strong>
            <button type="button" class="btn btn-quiet" aria-label="{transfer.from.name} ya ha pagado a {transfer.to.name}" onclick={() => (paying = transfer)}>Ya ha pagado</button>
          </li>
        {/each}
      </ul>
      <h3 class="mt-2">Saldo de cada uno</h3>
      <ul class="grid gap-2">
        {#each balances as { person, cents } (personKey(person))}
          <li class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
            <span class="truncate">{person.name}</span>
            <span class="font-semibold tabular-nums">{cents > 0 ? '+' : ''}{formatEuros(cents)}</span>
            <span class="col-span-2 h-2 overflow-hidden bg-line" aria-hidden="true">
              <span class={['block h-full origin-left ', cents > 0 ? 'bg-(--good)' : 'bg-danger']} style:transform="scaleX({Math.abs(cents) / most})"></span>
            </span>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section class="grid gap-3" aria-labelledby="expenses">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2 id="expenses">Gastos</h2>
      <button type="button" class="btn" onclick={() => (editing = 'new')}>Añadir gasto</button>
    </div>
    {#if total > 0}
      <Fold class="panel py-3" summaryClass="cursor-pointer font-semibold">
{#snippet summary()}En total, <span class="tabular-nums">{formatEuros(total)}</span>{/snippet}
        <dl class="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1">
          {#each spent as [key, { name, cents }] (key)}
            <dt class="truncate">{name}</dt><dd class="text-right tabular-nums">{formatEuros(cents)}</dd>
          {/each}
        </dl>
        {#if runtime !== 'android'}<button type="button" class="btn btn-quiet mt-3" onclick={download}>Descargar los gastos</button>{/if}
      </Fold>
    {/if}
    <ul class="grid gap-2">
      {#each expenses as expense (expense.id)}
        <li class="panel grid gap-1 py-3">
          <div class="flex items-baseline justify-between gap-3">
            <strong class="min-w-0 break-words">
              {expense.kind === 'payment' ? `${expense.paid_by.name} pagó a ${expense.shares[0]?.name}` : expense.title}
            </strong>
            <span class="text-lg font-semibold whitespace-nowrap tabular-nums">{formatEuros(expense.amount_cents)}</span>
          </div>
          <p class="hint break-words">
            {formatDate(expense.spent_at, 'short')}{expense.kind === 'payment'
              ? ''
              : `. Pagó ${expense.paid_by.name}, entre ${expense.shares.map(({ name }) => name).join(', ')}`}
          </p>
          {#if expense.can_manage}
            <div class="mt-1 flex gap-2">
              {#if expense.kind === 'expense'}<button type="button" class="btn btn-quiet px-3 text-sm" aria-label="Editar {expense.title}" onclick={() => (editing = expense)}>Editar</button>{/if}
              <button type="button" class="btn btn-quiet px-3 text-sm" aria-label="Borrar {expense.title}" onclick={() => (deleting = expense)}>Borrar</button>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  </section>
</div>

{#if editing}
  <Modal title={editing === 'new' ? 'Nuevo gasto' : 'Editar gasto'} {isDirty} onclose={() => (editing = null)}>
    <ExpenseForm
      {crowd}
      me={store.isShared ? store.me : (crowd[0] ?? store.me)}
      expense={editing === 'new' ? null : editing}
      ondirty={(value) => (isDirty = value)}
      onsave={async (data) => {
        await store.change({ type: 'expense', data });
        editing = null;
      }}
    />
  </Modal>
{/if}
{#if paying}
  {const transfer = $derived(paying)}
  <ConfirmDialog
    title="¿Apuntar el pago?"
    body="{transfer.from.name} ha dado {formatEuros(transfer.cents)} a {transfer.to.name}. GameBox no mueve dinero: solo ajusta las cuentas."
    confirmLabel="Apuntarlo"
    onconfirm={() => store.change({ type: 'expense', data: pay(transfer) })}
    onclose={() => (paying = null)}
  />
{/if}
{#if deleting}
  {const { id, title } = $derived(deleting)}
  <ConfirmDialog
    title="¿Borrar «{title}»?"
    body="Las cuentas se harán otra vez sin él."
    confirmLabel="Borrar"
    onconfirm={() => store.change({ type: 'delete', kind: 'expense', id })}
    onclose={() => (deleting = null)}
  />
{/if}

<style>
  .debt {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.875rem;
    padding: 0.875rem 1rem;
    border: 1px solid var(--line);
        border-radius: var(--radius);
    background: var(--surface);
  }
</style>
