import type { BuiltinSlug } from '@gamebox/core/constants';
import { problemOfCard } from '@gamebox/core/party/packs';
import { PACK_CARDS_MAX, packCardSchema, type PackCard } from '@gamebox/core/party/types';

export const usesList = (game: BuiltinSlug): boolean => game === 'tabu' || game === 'espia';

/** One card on each line: "word", "word | clue" or "word | one, two, three". */
export const toText = (cards: readonly PackCard[], game: BuiltinSlug): string =>
  cards
    .map(({ text, hint, list }) => {
      const extra = usesList(game) ? (list ?? []).map((word) => word.replaceAll(',', ' ')).join(', ') : (hint ?? '');
      return [text.replaceAll('|', '/'), extra.replaceAll('|', '/')].filter((part) => part !== '').join(' | ');
    })
    .join('\n');

export interface PackText {
  cards: PackCard[];
  /** What is wrong and in which line, in words. */
  problems: string[];
}

export function readText(text: string, game: BuiltinSlug): PackText {
  const cards: PackCard[] = [];
  const problems: string[] = [];
  const known = new Set<string>();
  text.split('\n').forEach((line, index) => {
    if (line.trim() === '') return;
    const say = (problem: string) => problems.push(`Línea ${index + 1}: ${problem}`);
    const [word = '', ...rest] = line.split('|');
    const extra = rest.join('|').trim();
    const list = extra.split(',').map((part) => part.trim()).filter((part) => part !== '');
    const card = packCardSchema.safeParse({
      text: word,
      ...(extra !== '' && (usesList(game) ? { list } : { hint: extra })),
    }).data;
    if (!card) return void say('está vacía o algo es demasiado largo.');
    const key = card.text.toLocaleLowerCase('es');
    if (known.has(key)) return void say(`«${card.text}» está repetida.`);
    known.add(key);
    const problem = problemOfCard(game, card);
    if (problem === 'too_long') return void say('tiene más de 60 letras.');
    if (problem === 'needs_list') {
      return void say(`a «${card.text}» le faltan ${game === 'tabu' ? 'palabras prohibidas' : 'papeles'}: al menos 3, separadas por comas.`);
    }
    cards.push(card);
  });
  if (cards.length > PACK_CARDS_MAX) problems.push(`Caben ${PACK_CARDS_MAX} como mucho y hay ${cards.length}.`);
  return { cards, problems };
}
