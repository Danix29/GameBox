import {
  parsePreferences,
  PREFERENCES_KEY,
  THEME_COLORS,
  type PreferenceValues,
} from './preferences-storage.ts';

function readStorage(): string | null {
  try {
    return localStorage.getItem(PREFERENCES_KEY);
  } catch {
    return null;
  }
}

class Preferences {
  #values = $state<PreferenceValues>(parsePreferences(readStorage()));

  get theme() {
    return this.#values.theme;
  }
  get uiMode() {
    return this.#values.uiMode;
  }
  get parentalFilter() {
    return this.#values.parentalFilter;
  }

  update(patch: Partial<PreferenceValues>): void {
    const next = { ...this.#values, ...patch };
    this.#values = next;

    const root = document.documentElement;
    root.dataset['theme'] = next.theme;
    root.dataset['uiMode'] = next.uiMode;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', THEME_COLORS[next.theme]);
    try {
      localStorage.setItem(PREFERENCES_KEY, JSON.stringify(next));
    } catch {
      // Storage unavailable: the preference lasts until the page closes.
    }
  }
}

export const preferences = new Preferences();
