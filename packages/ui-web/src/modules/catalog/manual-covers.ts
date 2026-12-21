import { db } from '../../lib/db.ts';
import { downloadCover } from '../../lib/library-api.ts';

const urls = new Map<string, Promise<string>>();

async function load(path: string): Promise<string> {
  const local = await db.covers.get(path);
  if (local && local.state !== 'to_delete') return URL.createObjectURL(local.blob);
  const blob = await downloadCover(path);
  await db.covers.put({ path, blob, state: 'stored' });
  return URL.createObjectURL(blob);
}

/** Address of a cover from our own storage, kept on the device after the first time. */
export function manualCoverUrl(path: string): Promise<string> {
  const known = urls.get(path);
  if (known) return known;
  const url = load(path);
  urls.set(path, url);
  url.catch(() => urls.delete(path));
  return url;
}
