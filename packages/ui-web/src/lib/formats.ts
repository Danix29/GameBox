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
  /** mayo de 2026 */
  month: date({ month: 'long', year: 'numeric' }),
  /** M */
  initial: date({ month: 'narrow' }),
};
const names = lazily(() => new Intl.ListFormat('es'));

export const formatNumber = (value: number, style: keyof typeof NUMBERS = 'plain'): string =>
  NUMBERS[style]().format(value);
export const formatDate = (value: Date | number | string, style: keyof typeof DATES): string =>
  DATES[style]().format(typeof value === 'string' ? Date.parse(value) : value);
/** «Ana, Luis y Marta». */
export const joinWords = (words: Iterable<string>): string => names().format(words);
