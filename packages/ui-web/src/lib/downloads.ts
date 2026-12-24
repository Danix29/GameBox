import { findDownloads, type Downloads } from '@gamebox/core';

export type Visitor = 'android' | 'ios' | 'windows' | 'other';

/** Which app to offer first. An iPad says that it is a Mac, but no Mac has a touch screen. */
export function detectVisitor({ userAgent, maxTouchPoints }: Pick<Navigator, 'userAgent' | 'maxTouchPoints'>): Visitor {
  if (/Android/.test(userAgent)) return 'android';
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return 'ios';
  return /Windows/.test(userAgent) ? 'windows' : 'other';
}

const LATEST = 'https://api.github.com/repos/Danix29/GameBox/releases/latest';
const PATIENCE_MS = 6000;

/** Null when it cannot be known: the page of the release always works. */
export async function latestDownloads(): Promise<Downloads | null> {
  try {
    const response = await fetch(LATEST, { signal: AbortSignal.timeout(PATIENCE_MS), credentials: 'omit' });
    return response.ok ? findDownloads(await response.json()) : null;
  } catch (error) {
    console.warn('The latest release could not be read', error);
    return null;
  }
}
