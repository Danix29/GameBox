/** Building one of these costs far more than using it, so each one is built once, when needed. */
const lazily = <T>(build: () => T): (() => T) => {
  let built: T | undefined;
  return () => (built ??= build());
};
const number = (options?: Intl.NumberFormatOptions) => lazily(() => new Intl.NumberFormat('es', options));
const date = (options: Intl.DateTimeFormatOptions) => lazily(() => new Intl.DateTimeFormat('es', options));

const NUMBERS = {
  plain: number(),
  /** 4,0 */
  tenths: number({ minimumFractionDigits: 1 }),
  /** 2,3 and never 2,333 */
  rounded: number({ maximumFractionDigits: 1 }),
  /** +12 */
  signed: number({ signDisplay: 'always' }),
};
const DATES = {
  /** 3 de mayo */
  day: date({ day: 'numeric', month: 'long' }),
  /** 3 may */
  short: date({ day: 'numeric', month: 'short' }),
  /** 3 may 2026 */
  full: date({ day: 'numeric', month: 'short', year: 'numeric' }),
  /** 3 de mayo de 2026 */
  long: date({ day: 'numeric', month: 'long', year: 'numeric' }),
  /** dom, 3 may 2026 */
  weekday: date({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
  /** 3 de mayo, 21:30 */
  moment: date({ day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }),
  /** viernes, 3 de mayo */
  weekend: date({ weekday: 'long', day: 'numeric', month: 'long' }),
  /** viernes, 3 de mayo, 21:30 */
  deadline: date({ weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }),
  /** mayo de 2026 */
  month: date({ month: 'long', year: 'numeric' }),
  /** M */
  initial: date({ month: 'narrow' }),
};
const names = lazily(() => new Intl.ListFormat('es'));
const either = lazily(() => new Intl.ListFormat('es', { type: 'disjunction' }));

/** Almost every number is one of these, and in Spanish they are written as they are. */
const isPlain = (value: number): boolean => Number.isInteger(value) && value >= 0 && value < 1000;

export const formatNumber = (value: number, style: keyof typeof NUMBERS = 'plain'): string =>
  style === 'plain' && isPlain(value) ? String(value) : NUMBERS[style]().format(value);
export const formatDate = (value: Date | number | string, style: keyof typeof DATES): string =>
  DATES[style]().format(typeof value === 'string' ? Date.parse(value) : value);
/** «Ana, Luis y Marta». */
export const joinWords = (words: Iterable<string>): string => names().format(words);
/** «Ana, Luis o Marta». */
export const joinChoices = (words: Iterable<string>): string => either().format(words);
