import { expect, it } from 'vitest';
import { formatCsv, parseCsv } from '../src/index.ts';

it('writes what the reader understands', () => {
  const rows = [['Nombre', 'Notas'], ['Catan; el clásico', 'Dice "hola"\nen dos líneas'], ['Ñu', '']];
  expect(parseCsv(formatCsv(rows))).toEqual(rows);
});
it('leaves the unknown empty and keeps the numbers', () => {
  expect(formatCsv([['a', null, 0, -5]])).toBe('\ufeffa;;0;-5\r\n');
});
it.each(['=1+1', '+34', '-2', '@SUM(A1)', "'=1"])('never lets %s run as a formula', (value) => {
  expect(formatCsv([[value]])).toBe(`\ufeff'${value}\r\n`);
});
