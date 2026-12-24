<script lang="ts">
  import {
    EXPENSE_PEOPLE_MAX,
    expenseSchema,
    formatEuros,
    parseEuros,
    personKey,
    splitEqually,
    type Expense,
    type PersonRef,
  } from '@gamebox/core/hangouts/expenses';
  import { Action } from '../../lib/action.svelte.ts';
  import Chip from '../../lib/components/Chip.svelte';
  import { UserError } from '../../lib/errors.ts';
  import { uniquePeople } from './crowd.ts';
  import PeoplePicker from './PeoplePicker.svelte';

  const {
    crowd,
    me,
    expense,
    onsave,
    ondirty,
  }: {
    crowd: readonly PersonRef[];
    me: PersonRef;
    expense: Expense | null;
    onsave: (expense: Expense) => Promise<void>;
    ondirty: (isDirty: boolean) => void;
  } = $props();

  const plain = (cents: number) => formatEuros(cents).replace(' €', '').replaceAll('.', '');
  /* The form starts from the expense and from then on is on its own. */
  // svelte-ignore state_referenced_locally
  const start = expense;
  let title = $state(start?.title ?? '');
  let amount = $state(start ? plain(start.amount_cents) : '');
  let category = $state<Expense['category']>(start?.category ?? 'hangout');
  // svelte-ignore state_referenced_locally
  let payerKey = $state(personKey(start?.paid_by ?? me));
  // svelte-ignore state_referenced_locally
  let people = $state.raw<PersonRef[]>(start?.shares.map(({ profile_id, name }) => ({ profile_id, name })) ?? [...crowd]);
  let split = $state<Expense['split']>(start?.split ?? 'equal');
  let parts = $state<Record<string, string>>(
    Object.fromEntries((start?.shares ?? []).map((share) => [personKey(share), plain(share.amount_cents)])),
  );
  const saving = new Action();
  // svelte-ignore state_referenced_locally
  const untouched = `${title}|${amount}`;
  $effect(() => ondirty(`${title}|${amount}` !== untouched));
  $effect(() => () => ondirty(false));

  const payers = $derived(uniquePeople([me, ...crowd, ...people, ...(start ? [start.paid_by] : [])]));
  const cents = $derived(parseEuros(amount));
  const amounts = $derived(
    split === 'equal'
      ? splitEqually(cents ?? 0, Math.max(1, people.length))
      : people.map((person) => parseEuros(parts[personKey(person)] || '0')),
  );
  const missing = $derived((cents ?? 0) - amounts.reduce<number>((total, part) => total + (part ?? 0), 0));

  const save = (event: SubmitEvent) => {
    event.preventDefault();
    void saving.run(async () => {
      if (!cents) throw new UserError('Escribe el importe, por ejemplo 12,50.');
      if (people.length === 0) throw new UserError('Elige entre quién se reparte.');
      if (missing !== 0) throw new UserError(missing > 0 ? `Faltan ${formatEuros(missing)} por repartir.` : `Sobran ${formatEuros(-missing)}.`);
      const settled = new Map((start?.shares ?? []).map((share) => [personKey(share), share.settled_at]));
      const data = expenseSchema.safeParse({
        id: start?.id ?? crypto.randomUUID(),
        title,
        category,
        kind: 'expense',
        amount_cents: cents,
        paid_by: payers.find((person) => personKey(person) === payerKey) ?? me,
        split,
        shares: people
          .map((person, index) => ({ ...person, amount_cents: amounts[index] ?? 0, settled_at: settled.get(personKey(person)) ?? null }))
          // Someone who pays nothing has nothing to do with it.
          .filter(({ amount_cents }) => amount_cents > 0),
        spent_at: start?.spent_at ?? new Date().toISOString(),
      }).data;
      if (!data) throw new UserError('Falta el concepto o algún importe no es válido.');
      await onsave(data);
    });
  };
</script>

<form class="grid gap-5" onsubmit={save}>
  <div class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_9rem]">
    <label class="field">Concepto<input class="input" bind:value={title} maxlength="80" placeholder="Pizza" autocomplete="off" required /></label>
    <label class="field">Importe en euros<input class="input" bind:value={amount} inputmode="decimal" placeholder="0,00" autocomplete="off" required /></label>
  </div>
  <div class="flex flex-wrap gap-2" role="group" aria-label="Tipo de gasto">
    <Chip pressed={category === 'hangout'} onclick={() => (category = 'hangout')}>De la quedada</Chip>
    <Chip pressed={category === 'game'} onclick={() => (category = 'game')}>Un juego a medias</Chip>
  </div>
  <label class="field">
    Quién ha pagado
    <select class="input" bind:value={payerKey}>
      {#each payers as person (personKey(person))}<option value={personKey(person)}>{person.name}</option>{/each}
    </select>
  </label>
  <PeoplePicker label="Entre quién se reparte" {crowd} chosen={people} max={EXPENSE_PEOPLE_MAX} onchange={(next) => (people = next)} />
  <div class="grid gap-3">
    <div class="flex flex-wrap gap-2" role="group" aria-label="Cómo se reparte">
      <Chip pressed={split === 'equal'} onclick={() => (split = 'equal')}>A partes iguales</Chip>
      <Chip pressed={split === 'custom'} onclick={() => (split = 'custom')}>Cada uno lo suyo</Chip>
    </div>
    {#if split === 'custom'}
      {#each people as person (personKey(person))}
        <label class="grid grid-cols-[minmax(0,1fr)_7rem] items-center gap-3">
          <span class="truncate">{person.name}</span>
          <input class="input" bind:value={parts[personKey(person)]} inputmode="decimal" placeholder="0,00" aria-label="Parte de {person.name}" />
        </label>
      {/each}
      <p class="hint" role="status">{missing === 0 ? 'Cuadra.' : missing > 0 ? `Faltan ${formatEuros(missing)}.` : `Sobran ${formatEuros(-missing)}.`}</p>
    {:else if cents && people.length > 0}
      <p class="hint" role="status">{formatEuros(amounts[0] ?? 0)} cada uno{(amounts[0] ?? 0) === amounts.at(-1) ? '' : ', con algún céntimo de diferencia'}.</p>
    {/if}
  </div>
  {#if saving.error}<p class="text-danger" role="alert">{saving.error}</p>{/if}
  <button class="btn justify-self-start" disabled={saving.busy}>{saving.busy ? 'Guardando…' : 'Guardar gasto'}</button>
</form>
