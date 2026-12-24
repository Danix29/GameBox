import type { ExternalGame, PlatformId } from '@gamebox/core';
import {
  boxKey,
  chooseGame,
  createShelfIndex,
  placeItem,
  resolveDetection,
  withMatches,
  type ShelfIndex,
  type ShelfScanDetection,
  type ShelfScanResolvedItem,
  type ShelfScanResponse,
} from '@gamebox/core/shelf-scan';
import { toUserMessage, UserError } from '../../lib/errors.ts';
import type { ShelfEntry } from '../../lib/importer.ts';
import { oneOf, unique } from '../../lib/lookup.ts';
import { getBggGames, ProxyFailure, scanShelf, searchBgg, searchIgdb } from '../../lib/proxy.ts';
import { compressShelfPhoto } from './cover-file.ts';

type Kind = ShelfScanDetection['kind'];

/** BGG answers once every five seconds, but it describes up to twenty games at once. */
const CANDIDATES = 4;
const BATCH: Record<Kind, number> = { board: 5, video: 1 };
const CATALOGS: Record<Kind, string> = { board: 'BoardGameGeek', video: 'IGDB' };

export interface ScanServices {
  compress: (file: File) => Promise<Blob>;
  scan: (photo: Blob, bypassSoftLimit: boolean) => Promise<ShelfScanResponse>;
  searchBgg: (text: string) => Promise<{ bggId: string }[]>;
  getBggGames: (ids: readonly string[]) => Promise<ExternalGame[]>;
  searchIgdb: (text: string) => Promise<ExternalGame[]>;
}
const SERVICES: ScanServices = { compress: compressShelfPhoto, scan: scanShelf, searchBgg, getBggGames, searchIgdb };

/** Photos in, boxes out: reads them one by one while the catalogs say what each box is. */
export class ShelfScan {
  items = $state.raw<readonly ShelfScanResolvedItem[]>([]);
  isReading = $state(false);
  /** Boxes that a catalog has not answered about yet. */
  waitingFor = $state.raw<readonly string[]>([]);
  photosLeft = $state(0);
  photosRead = $state(0);
  error = $state('');
  /** What failed without stopping the rest. */
  notes = $state.raw<readonly string[]>([]);
  usage = $state.raw<ShelfScanResponse['usage'] | null>(null);
  /** The daily limit was reached, and the person may go on anyway. */
  askToGoOn = $state(false);

  readonly #services: ScanServices;
  readonly #photos: File[] = [];
  readonly #running: Record<Kind, boolean> = { board: false, video: false };
  #shelf: ShelfIndex = createShelfIndex([]);
  #isStopped = false;

  constructor(services: ScanServices = SERVICES) {
    this.#services = services;
  }

  /** The library where they will go. */
  setShelf(shelf: ShelfIndex): void {
    this.#shelf = shelf;
    this.items = this.items.map((item) => placeItem(item, shelf));
  }

  async read(files: readonly File[], bypassSoftLimit = false): Promise<void> {
    this.#photos.push(...files);
    this.photosLeft = this.#photos.length;
    if (this.isReading) return;
    this.isReading = true;
    this.error = '';
    this.askToGoOn = false;
    this.#isStopped = false;
    try {
      for (let file = this.#photos[0]; file && !this.#isStopped; file = this.#photos[0]) {
        await this.#readPhoto(file, bypassSoftLimit);
        this.#photos.shift();
        this.photosLeft = this.#photos.length;
      }
    } catch (error) {
      this.askToGoOn = error instanceof ProxyFailure && error.body.canBypass === true;
      if (error instanceof ProxyFailure && error.body.limit !== undefined) {
        this.usage = { used: error.body.used ?? error.body.limit, limit: error.body.limit };
      }
      if (!this.askToGoOn) this.error = toUserMessage(error);
    } finally {
      this.isReading = false;
    }
  }

  async #readPhoto(file: File, bypassSoftLimit: boolean): Promise<void> {
    let photo: Blob;
    try {
      photo = await this.#services.compress(file);
    } catch (error) {
      // The other photos may be fine.
      this.#note(error instanceof UserError ? error.message : 'Una de las fotos no se ha podido abrir.');
      return;
    }
    const { detections, usage } = await this.#services.scan(photo, bypassSoftLimit);
    this.usage = usage;
    this.photosRead += 1;
    const isKnown = oneOf(this.items.map(({ key }) => key));
    const items = detections.flatMap((detection) => {
      const key = boxKey(detection);
      return isKnown(key) ? [] : [resolveDetection(detection, key, this.#shelf)];
    });
    this.items = [...this.items, ...items];
    // What is already there needs no cover, and would only make the rest wait.
    const wanted = items.filter((item) => !item.alreadyOwned).map(({ key }) => key);
    this.waitingFor = [...this.waitingFor, ...wanted];
    for (const kind of ['board', 'video'] as const) void this.#lookUp(kind);
  }

  /** One line per catalog, so that a slow one does not stop the other. */
  async #lookUp(kind: Kind): Promise<void> {
    if (this.#running[kind]) return;
    this.#running[kind] = true;
    const nextBatch = () => {
      const isWaiting = oneOf(this.waitingFor);
      return this.items.filter((item) => item.detection.kind === kind && isWaiting(item.key)).slice(0, BATCH[kind]);
    };
    try {
      for (let batch = nextBatch(); batch.length > 0; batch = nextBatch()) {
        const titles = batch.map(({ detection }) => detection.title);
        const isWanted = () => batch.some(({ key }) => this.waitingFor.includes(key));
        const found = await (kind === 'board' ? this.#findBoards(titles, isWanted) : this.#findVideos(titles));
        batch.forEach(({ key }, index) => {
          // The person may have decided meanwhile.
          if (this.waitingFor.includes(key)) this.#change(key, (item) => withMatches(item, found[index] ?? [], this.#shelf));
        });
        this.#stopWaiting(batch.map(({ key }) => key));
      }
    } catch (error) {
      this.#note(`${toUserMessage(error)} Los que no se han podido buscar en ${CATALOGS[kind]} se guardarán solo con su nombre.`);
      this.#stopWaiting(this.items.filter(({ detection }) => detection.kind === kind).map(({ key }) => key));
    } finally {
      this.#running[kind] = false;
    }
  }

  async #findBoards(titles: readonly string[], isWanted = () => true): Promise<ExternalGame[][]> {
    const ids: string[][] = [];
    for (const title of titles) {
      if (!isWanted()) return [];
      ids.push((await optional(this.#services.searchBgg(title))).slice(0, CANDIDATES).map(({ bggId }) => bggId));
    }
    const wanted = unique(ids.flat());
    const games = wanted.length > 0 && isWanted() ? await this.#services.getBggGames(wanted) : [];
    return ids.map((some) => some.flatMap((id) => games.find((game) => game.external_ids.bgg_id === id) ?? []));
  }

  async #findVideos(titles: readonly string[]): Promise<ExternalGame[][]> {
    const found: ExternalGame[][] = [];
    for (const title of titles) found.push(await optional(this.#services.searchIgdb(title)));
    return found;
  }

  /** Another name for the same box, typed by hand. */
  async search(kind: Kind, text: string): Promise<ExternalGame[]> {
    const [found = []] = await (kind === 'board' ? this.#findBoards([text]) : this.#findVideos([text]));
    return found.slice(0, CANDIDATES);
  }

  /** Leaves the rest with just their names. */
  stopSearching(): void {
    this.waitingFor = [];
  }
  /** Nobody is looking any more. */
  stop(): void {
    this.#isStopped = true;
    this.#photos.length = 0;
    this.photosLeft = 0;
    this.stopSearching();
  }

  toggle(key: string): void {
    this.#change(key, (item) => ({ ...item, isSelected: !item.isSelected }));
  }
  choose(key: string, game: ExternalGame): void {
    this.#stopWaiting([key]);
    this.#change(key, (item) => chooseGame(item, game, this.#shelf));
  }
  /** None of the catalogs has it: a game of my own with this name. */
  rename(key: string, title: string): void {
    this.#stopWaiting([key]);
    this.#change(key, (item) => {
      const own = placeItem(chooseGame(item, null, this.#shelf), this.#shelf, { title });
      return { ...own, isSelected: !own.alreadyOwned };
    });
  }
  setPlatform(key: string, platformId: PlatformId): void {
    this.#change(key, (item) => placeItem(item, this.#shelf, { platformId }));
  }
  clear(): void {
    this.items = [];
    this.photosRead = 0;
    this.notes = [];
  }

  #change(key: string, change: (item: ShelfScanResolvedItem) => ShelfScanResolvedItem): void {
    this.items = this.items.map((item) => (item.key === key ? change(item) : item));
  }
  #stopWaiting(keys: readonly string[]): void {
    const isDone = oneOf(keys);
    this.waitingFor = this.waitingFor.filter((key) => !isDone(key));
  }
  #note(text: string): void {
    if (!this.notes.includes(text)) this.notes = [...this.notes, text];
  }
}

/** A title that the catalog does not accept as a search is just a title without results. */
async function optional<T>(request: Promise<T[]>): Promise<T[]> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof ProxyFailure && error.code === 'INVALID_REQUEST') return [];
    throw error;
  }
}

export const toShelfEntries = (
  items: readonly ShelfScanResolvedItem[],
  status: ShelfEntry['item']['status'],
): ShelfEntry[] =>
  items.flatMap((entry): ShelfEntry[] => {
    if (!entry.isSelected) return [];
    const common = { item: { platform_id: entry.platformId, status }, isExtraCopy: entry.alreadyOwned };
    return entry.game
      ? [{ ...common, game: entry.game }]
      : [{ ...common, game: null, kind: entry.detection.kind, title: entry.title }];
  });
