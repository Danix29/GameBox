import * as z from 'zod/mini';

const idSchema = z.uuid();
const timestampSchema = z.iso.datetime({ offset: true });
export const EXPENSE_MAX_CENTS = 10_000_000;
export const EXPENSE_PEOPLE_MAX = 30;
export const EXPENSE_CATEGORIES = ['hangout', 'game'] as const;
export const EXPENSE_KINDS = ['expense', 'payment'] as const;

/** Someone with a profile, or only a name typed by hand. */
export const personRefSchema = z.object({
  profile_id: z.nullable(idSchema),
  name: z.string().check(z.trim(), z.minLength(1), z.maxLength(40)),
});
export type PersonRef = z.infer<typeof personRefSchema>;

const centsSchema = z.int().check(z.gte(0), z.lte(EXPENSE_MAX_CENTS));
export const expenseSchema = z.object({
  id: idSchema,
  title: z.string().check(z.trim(), z.minLength(1), z.maxLength(80)),
  category: z.enum(EXPENSE_CATEGORIES),
  /** A payment is money that one person gives another to settle up. */
  kind: z.enum(EXPENSE_KINDS),
  amount_cents: centsSchema.check(z.gte(1)),
  paid_by: personRefSchema,
  split: z.enum(['equal', 'custom']),
  shares: z.array(z.extend(personRefSchema, { amount_cents: centsSchema, settled_at: z.nullable(timestampSchema) })).check(z.minLength(1), z.maxLength(EXPENSE_PEOPLE_MAX)),
  spent_at: timestampSchema,
}).check(z.refine(({ amount_cents, shares }) => sumCents(shares) === amount_cents, {
  message: 'The shares do not add up',
  path: ['shares'],
}), z.refine(({ shares }) => new Set(shares.map(personKey)).size === shares.length, {
  message: 'Someone appears twice',
  path: ['shares'],
}));
export type Expense = z.infer<typeof expenseSchema>;
export type ExpenseShare = Expense['shares'][number];

const sumCents = (shares: readonly { amount_cents: number }[]) =>
  shares.reduce((total, share) => total + share.amount_cents, 0);

/** The same guest name is the same person. */
export const personKey = ({ profile_id, name }: PersonRef): string =>
  profile_id ?? `guest:${name.trim().toLocaleLowerCase('es')}`;

/** Whole cents that always add up: the first people pay the cents left over. */
export function splitEqually(amountCents: number, people: number): number[] {
  const base = Math.floor(amountCents / people);
  const extra = amountCents - base * people;
  return Array.from({ length: people }, (_, index) => base + (index < extra ? 1 : 0));
}

/** "12,5", "1.234,56" or "12.50" in cents. Null when it is not an amount. */
export function parseEuros(text: string): number | null {
  const clean = text.replace(/[\s€]/g, '');
  // With both signs, or with groups of three, the dot separates thousands.
  const plain = /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(clean) ? clean.replaceAll('.', '') : clean;
  const match = /^(\d{1,6})(?:[.,](\d{1,2}))?$/.exec(plain);
  if (!match) return null;
  // Text to integer without passing through 0.1 + 0.2.
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return cents <= EXPENSE_MAX_CENTS ? cents : null;
}

export const formatEuros = (cents: number): string => {
  const absolute = Math.abs(cents);
  const whole = String(Math.floor(absolute / 100)).replace(/\B(?=(\d{3})+$)/g, '.');
  return `${cents < 0 ? '-' : ''}${whole},${String(absolute % 100).padStart(2, '0')} €`;
};

export interface Balance {
  person: PersonRef;
  /** Positive: the others owe them. */
  cents: number;
}
export interface Transfer {
  from: PersonRef;
  to: PersonRef;
  cents: number;
}

/** What is still open. A settled share no longer counts for either side. O(shares). */
export function computeBalances(expenses: readonly Expense[]): Balance[] {
  const balances = new Map<string, Balance>();
  const move = (person: PersonRef, cents: number) => {
    const key = personKey(person);
    const known = balances.get(key);
    if (known) known.cents += cents;
    else balances.set(key, { person: { profile_id: person.profile_id, name: person.name }, cents });
  };
  for (const { paid_by, shares } of expenses) {
    for (const share of shares) {
      if (share.settled_at !== null) continue;
      move(paid_by, share.amount_cents);
      move(share, -share.amount_cents);
    }
  }
  return [...balances.values()].sort((a, b) => b.cents - a.cents || compareNames(a, b));
}

const compareNames = (a: Balance, b: Balance) => (personKey(a.person) < personKey(b.person) ? -1 : 1);

/**
 * Who pays whom. Debts that cancel out exactly are paired first and the rest go from the largest
 * down, so there are never more transfers than people minus one. O(n log n): the true minimum in
 * every case is an NP-complete problem, and with a group of friends the result is the same.
 */
export function simplifyDebts(expenses: readonly Expense[]): Transfer[] {
  const balances = computeBalances(expenses).filter(({ cents }) => cents !== 0);
  const debtorsByAmount = new Map<number, Balance[]>();
  for (const balance of balances) {
    if (balance.cents < 0) {
      debtorsByAmount.set(-balance.cents, [...(debtorsByAmount.get(-balance.cents) ?? []), balance]);
    }
  }
  const transfers: Transfer[] = [];
  const paired = new Set<Balance>();
  const creditors = balances.filter((creditor) => {
    if (creditor.cents < 0) return false;
    const debtor = debtorsByAmount.get(creditor.cents)?.shift();
    if (!debtor) return true;
    paired.add(debtor);
    transfers.push({ from: debtor.person, to: creditor.person, cents: creditor.cents });
    return false;
  });
  const debtors = balances.filter((balance) => balance.cents < 0 && !paired.has(balance)).reverse();

  let next = 0;
  for (const creditor of creditors) {
    let missing = creditor.cents;
    while (missing > 0) {
      // Everything adds up to zero, so while someone is owed there is someone who owes.
      const debtor = debtors[next] as Balance;
      const cents = Math.min(missing, -debtor.cents);
      transfers.push({ from: debtor.person, to: creditor.person, cents });
      missing -= cents;
      debtor.cents += cents;
      if (debtor.cents === 0) next += 1;
    }
  }
  return transfers.sort((a, b) => b.cents - a.cents);
}
