import type { Profile, ProfileUpdate } from '@gamebox/core';
import { greet } from './preconnect.ts';
import { mayHaveSession } from './auth-storage.ts';
import { isNetworkError, toUserMessage } from './errors.ts';
import type { PreferenceValues } from './preferences-storage.ts';
import { preferences } from './preferences.svelte.ts';

type Status = 'loading' | 'signed-out' | 'signed-in' | 'error';

/** Supabase, Zod and Dexie stay out of the initial bundle and load on first use. */
const loadApi = () => import('./api.ts');
const loadSync = () => import('./library-sync.svelte.ts');

class Session {
  status = $state<Status>('loading');
  profile = $state.raw<Profile | null>(null);
  error = $state('');
  /** Whoever only needs this is not disturbed when the profile is read again. */
  readonly myId = $derived(this.profile?.id ?? null);
  readonly myName = $derived(this.profile?.display_name ?? null);
  #listening = false;

  async start(): Promise<void> {
    if (!mayHaveSession(localStorage, location.search)) {
      this.status = 'signed-out';
      return;
    }
    greet(import.meta.env['VITE_SUPABASE_URL']);
    // Both are needed, so neither waits for the other.
    void loadSync().catch(() => undefined);
    // The last known profile opens the library at once, even without connection.
    const stored = await loadApi().then((api) => api.getStoredProfile(), () => null);
    if (stored && this.status === 'loading') await this.#open(stored);
    if (!navigator.onLine && stored) {
      addEventListener('online', () => void this.refresh(), { once: true });
      return;
    }
    await this.refresh();
  }

  async refresh(): Promise<void> {
    try {
      const api = await loadApi();
      if (!this.#listening) {
        this.#listening = true;
        // Covers sign-ins and sign-outs made in another tab.
        api.onSessionChange((signedIn) => {
          if (!signedIn) this.#reset();
          else if (this.status === 'signed-out') setTimeout(() => void this.refresh());
        });
      }
      if ((await api.getSession()) === null) {
        this.#reset();
        return;
      }
      await this.#open(await api.getMyProfile());
    } catch (error) {
      if (this.status === 'signed-in' && isNetworkError(error)) return;
      console.error(error);
      this.error = toUserMessage(error);
      this.status = 'error';
    }
  }

  async #open(profile: Profile): Promise<void> {
    await (await loadSync()).librarySync.start(profile.id);
    this.profile = profile;
    this.status = 'signed-in';
    this.error = '';
    preferences.update({
      theme: profile.theme,
      uiMode: profile.ui_mode,
      parentalFilter: profile.parental_filter_default,
    });
  }

  /** Applies at once on this device, then stores the choice in the account if there is one. */
  async changePreferences(patch: Partial<PreferenceValues>): Promise<void> {
    preferences.update(patch);
    if (!this.profile) return;
    const update: ProfileUpdate = {
      theme: preferences.theme,
      ui_mode: preferences.uiMode,
      parental_filter_default: preferences.parentalFilter,
    };
    await this.saveProfile(update);
  }

  async saveProfile(patch: ProfileUpdate): Promise<void> {
    if (!this.profile) return;
    const { id } = this.profile;
    const api = await loadApi();
    await api.updateProfile(id, patch);
    this.profile = await api.getMyProfile();
  }

  /** Changes that exist only on this device and would be lost by signing out. */
  async countPendingChanges(): Promise<number> {
    const sync = await loadSync();
    await sync.librarySync.request();
    return sync.countPendingChanges();
  }

  async signOut(): Promise<void> {
    (await loadSync()).librarySync.stop();
    const api = await loadApi();
    await this.#stopPush();
    await api.signOut();
    this.#reset();
  }

  async deleteAccount(): Promise<void> {
    if (!this.profile) return;
    const { id } = this.profile;
    const api = await loadApi();
    await this.#stopPush();
    await api.deleteMyAccount(id);
    this.#reset();
  }

  /** Whoever uses this device next must not read notices of this account. */
  async #stopPush(): Promise<void> {
    try {
      await (await import('./push.ts')).disablePush();
    } catch (error) {
      console.warn('The push subscription is still on the server', error);
    }
  }

  #reset(): void {
    void loadSync().then(({ librarySync }) => librarySync.stop());
    this.profile = null;
    this.error = '';
    this.status = 'signed-out';
  }
}

export const session = new Session();
