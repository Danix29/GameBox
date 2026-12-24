const DELIMITERS = [',', ';', '\t'] as const;

/** Picks the delimiter that appears most in the header, ignoring quoted text. */
function detectDelimiter(text: string): string {
  const header = text.slice(0, text.search(/[\r\n]|$/)).replace(/"[^"]*"/g, '');
  const count = (delimiter: string) => header.split(delimiter).length;
  return DELIMITERS.reduce((best, next) => (count(next) > count(best) ? next : best));
}

/**
 * RFC 4180 reader: quoted fields may contain delimiters, quotes ("") and line breaks.
 * Runs once over the text. An unclosed quote simply ends with the file.
 */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\ufeff/, '');
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  const endRow = () => {
    row.push(field);
    field = '';
    if (row.some((value) => value.trim() !== '')) rows.push(row);
    row = [];
  };

  for (let index = 0; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (quoted) {
      if (char !== '"') field += char;
      else if (text.charAt(index + 1) === '"') {
        field += '"';
        index += 1;
      } else quoted = false;
    } else if (char === '"' && field === '') quoted = true;
    else if (char === delimiter) {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') endRow();
    else field += char;
  }
  endRow();
  return rows;
}

/**
 * Text starting with these characters runs as a formula if it ever reaches a spreadsheet,
 * so it is dropped on the way in. A leading apostrophe is how other tools escape them.
 */
export const stripFormulaPrefix = (value: string): string =>
  value.replace(/^[\s']*[=+\-@][=+\-@\s]*/, '').trim();

/** The way back. An apostrophe keeps a spreadsheet from running what someone typed as a formula. */
function csvField(value: string | number | null): string {
  if (value === null) return '';
  const text = typeof value === 'string' && /^[\s']*[=+\-@]/.test(value) ? `'${value}` : String(value);
  return /["\n\r;,\t]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** With semicolons and a mark at the start, so that Excel in Spanish opens it with a double click. */
export const formatCsv = (rows: readonly (readonly (string | number | null)[])[]): string =>
  `\ufeff${rows.map((row) => row.map(csvField).join(';')).join('\r\n')}\r\n`;
