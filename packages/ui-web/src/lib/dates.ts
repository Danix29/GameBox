/** `YYYY-MM-DDTHH:mm` in the time of this device. */
export function toLocalInput(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

const FRIDAY = 5;
const WEEKDAY = new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long' });

/** «Viernes, 2 de enero» and the two days after it. During a weekend, what is left of it and the next one. */
export function nextWeekend(now: Date): string[] {
  const today = now.getDay();
  const isWeekend = today === 0 || today > FRIDAY;
  const start = isWeekend ? 0 : FRIDAY - today;
  const untilSunday = isWeekend ? (7 - today) % 7 : 2;
  const days = Array.from({ length: untilSunday + 1 }, (_, index) => start + index);
  // Saturday or Sunday leave too little to choose from.
  if (isWeekend) days.push(...[5, 6, 7].map((day) => day + untilSunday));
  return days.map((offset) => {
    const text = WEEKDAY.format(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
    return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
  });
}

/** The same hour some days later, or earlier when negative. */
export const inDays = (days: number, from = new Date()): Date => {
  const date = new Date(from);
  date.setDate(date.getDate() + days);
  return date;
};
