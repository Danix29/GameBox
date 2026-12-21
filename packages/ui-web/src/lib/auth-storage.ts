export const AUTH_STORAGE_KEY = 'gamebox-auth';

/** Decides whether the account code must load at startup, without loading it to find out. */
export function mayHaveSession(storage: Pick<Storage, 'getItem'>, search: string): boolean {
  if (new URLSearchParams(search).has('code')) return true;
  try {
    return storage.getItem(AUTH_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}
