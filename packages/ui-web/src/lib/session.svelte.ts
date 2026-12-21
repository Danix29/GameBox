import type { Profile, ProfileUpdate } from '@gamebox/core';
import { mayHaveSession } from './auth-storage.ts';
import { toUserMessage } from './errors.ts';
import type { PreferenceValues } from './preferences-storage.ts';
import { preferences } from './preferences.svelte.ts';

type Status = 'loading' | 'signed-out' | 'signed-in' | 'error';

/** Supabase, Zod and Dexie stay out of the initial bundle and load on first use. */
const loadApi = () => import('./api.ts');

class Session {
  status = $state<Status>('loading');
  profile = $state.raw<Profile | null>(null);
  error = $state('');
  #listening = false;

  async start(): Promise<void> {
    if (!mayHaveSession(localStorage, location.search)) {
      this.status = 'signed-out';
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
      const profile = await api.getMyProfile();
      this.profile = profile;
      this.status = 'signed-in';
      this.error = '';
      preferences.update({
        theme: profile.theme,
        uiMode: profile.ui_mode,
        parentalFilter: profile.parental_filter_default,
      });
    } catch (error) {
      console.error(error);
      this.error = toUserMessage(error);
      this.status = 'error';
    }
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

  async signOut(): Promise<void> {
    const api = await loadApi();
    await api.signOut();
    this.#reset();
  }

  async deleteAccount(): Promise<void> {
    const api = await loadApi();
    await api.deleteMyAccount();
    this.#reset();
  }

  #reset(): void {
    this.profile = null;
    this.error = '';
    this.status = 'signed-out';
  }
}

export const session = new Session();
