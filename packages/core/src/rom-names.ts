/** File types that emulators read. Mirrors ROM_EXTENSIONS in the desktop agent (roms.rs). */
export const ROM_EXTENSIONS = [
  'nsp', 'xci', 'iso', 'chd', 'rvz', 'cia', '3ds', 'nds', 'gba', 'sfc', 'nes', 'z64', 'pbp', 'bin',
  'cue', 'wbfs', 'pkg',
] as const;

const FILE_NAME_MAX = 255;
const TITLE_MAX = 200;

const EXTENSION = new RegExp(`\\.(?:${ROM_EXTENSIONS.join('|')})$`, 'i');

const REGIONS =
  'usa|europe|japan|world|spain|france|germany|italy|uk|united kingdom|australia|korea|china|asia|brazil|canada|' +
  'netherlands|sweden|norway|denmark|finland|russia|taiwan|hong kong|scandinavia|latin america|portugal|poland|' +
  'greece|mexico|india|turkey|unknown|us|eu|eur|jp|jpn|ger|fra|ita|esp|spa|eng|kor|chn|twn|' +
  'pal|ntsc(?:-[ujc])?|ju|ue|je|jue|[uejwsfgikac]';
const LANGUAGES = '(?:en|es|fr|de|it|pt|nl|sv|no|da|fi|ja|ko|zh|ru|pl|cs|hu|tr|el|he|ar|ca)(?:-[a-z]{2,4})?|m(?:ulti)? ?\\d+';
const RELEASES =
  'rev(?:ision)? ?[a-z0-9.]{1,6}|v(?:er(?:sion)?)?\\.? ?\\d[\\d.]*[a-z]?|update ?[\\d.]*|dlc|' +
  '(?:beta|alpha|proto|prototype|demo|sample|kiosk|promo)(?: ?\\d{1,2})?|unl|unlicensed|pirate|hack|aftermarket|homebrew|' +
  'virtual console|switch online|eshop|psn|digital|reprint|nkit|decrypted|encrypted|trimmed|' +
  '\\d{4}-\\d{2}-\\d{2}';
const PARTS = '(?:disc|disk|cd|dvd|track|side|card) ?(?:\\d{1,2}|[a-d])(?: of \\d{1,2})?';
const CODES = '[0-9a-f]{8}|[0-9a-f]{16}';

/** What a pair of parentheses may hold and still be a label. Anything else is part of the title. */
const LABEL = new RegExp(`^(?:${REGIONS}|${LANGUAGES}|${RELEASES}|${PARTS}|${CODES})$`, 'i');

/** Serial numbers of discs and digital games: SLUS-01234, SLES_123.45, BLES01234, CUSA00001. */
const SERIAL =
  /(?<![a-z0-9])(?:S[CL][A-Z]{2}|[BN]P?[CLP][A-Z]{2}|CUSA|PPSA|UL[A-Z]{2}|UC[A-Z]{2}|PCS[A-H])[-_ ]?\d{3}\.?\d{2}(?![a-z0-9])/gi;
const TITLE_ID = /(?<![0-9a-z])[0-9a-f]{16}(?![0-9a-z])/gi;
const LOOSE_VERSION = /[ ._-]v\d+(?:\.\d+)+$/i;
const LOOSE_DISC = /[ ._-]+(?:disc|disk|cd) ?\d{1,2}$/i;
/** Numbered sets write "0123 - Name". Without the zero it could be "1943 - The Battle of Midway". */
const SET_NUMBER = /^0\d{3} - (?=\S)/;
/** Catalogs file "Legend of Zelda, The - …" under L. */
const MOVED_ARTICLE = /^([^,]+), (The|An?|El|La|Los|Las|Le|Les|Der|Das)(?= - |$)/;

/** Scene names have dots for spaces, but "F.E.A.R" does not. */
function spaceOut(name: string): string {
  if (/\s/.test(name)) return name;
  if (name.includes('_')) return name.replaceAll('_', ' ');
  const parts = name.split('.');
  if (parts.length < 3) return name;
  return parts.reduce((title, part, index) => {
    const isInitial = part.length === 1 && parts[index - 1]?.length === 1;
    return `${title}${isInitial ? '.' : ' '}${part}`;
  });
}

const tidy = (name: string) => name.replace(/\s+/g, ' ').replace(/^[\s,_-]+|[\s,_-]+$/g, '');

/**
 * The name of a game from the name of its file. Square brackets always hold dump details;
 * parentheses only go when everything inside is a known label. A name made only of labels
 * comes back whole: a strange title is better than none.
 */
export function cleanRomFilename(filename: string): string {
  const base = filename.replace(/^.*[\\/]/s, '').slice(-FILE_NAME_MAX);
  const stem = base.replace(EXTENSION, '');
  const labelsOut = stem
    .replace(/\[[^\][]*\]/g, ' ')
    .replace(/\(([^()]*)\)/g, (group, content: string) =>
      content.split(/[,+]/).every((label) => LABEL.test(label.trim())) ? ' ' : group);
  const title = tidy(
    spaceOut(labelsOut.trim())
      .replace(SERIAL, ' ')
      .replace(TITLE_ID, ' ')
      .trim()
      .replace(LOOSE_VERSION, '')
      .replace(LOOSE_DISC, '')
      .replace(SET_NUMBER, ''),
  ).replace(MOVED_ARTICLE, '$2 $1');
  return (title || tidy(stem.replace(/[[\]()]/g, ' ')) || stem.trim()).slice(0, TITLE_MAX);
}
