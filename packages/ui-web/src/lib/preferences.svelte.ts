import {
  DARK_QUERY,
  parsePreferences,
  PREFERENCES_KEY,
  shownTheme,
  THEME_COLORS,
  themeChoice,
  type PreferenceValues,
} from './preferences-storage.ts';
import { isReduced } from './spring.ts';

function readStorage(): string | null {
  try {
    return localStorage.getItem(PREFERENCES_KEY);
  } catch {
    return null;
  }
}

/** Tests render components without a browser. */
const isSystemDark = (): boolean => typeof matchMedia === 'function' && matchMedia(DARK_QUERY).matches;

/** Fades from one theme to the other, where the browser knows how. */
function paint(change: () => void): void {
  if (isReduced() || !('startViewTransition' in document)) change();
  else document.startViewTransition(change);
}

class Preferences {
  #values = $state<PreferenceValues>(parsePreferences(readStorage()));
  #shown = $state(shownTheme(this.#values, isSystemDark()));
  readonly themeChoice = $derived(themeChoice(this.#values));

  /** The one of the account. What is drawn depends on `shownTheme`, which may be the phone's. */
  get theme() {
    return this.#values.theme;
  }
  get shownTheme() {
    return this.#shown;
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
    document.documentElement.dataset['uiMode'] = next.uiMode;
    this.#showTheme();
    try {
      localStorage.setItem(PREFERENCES_KEY, JSON.stringify(next));
    } catch {
      // Storage unavailable: the preference lasts until the page closes.
    }
  }

  /** The phone may turn dark at sunset with the app open. */
  watchSystem(): void {
    matchMedia(DARK_QUERY).addEventListener('change', () => this.#showTheme());
  }

  #showTheme(): void {
    const root = document.documentElement;
    const theme = shownTheme(this.#values, isSystemDark());
    if (root.dataset['theme'] === theme) return;
    paint(() => {
      root.dataset['theme'] = theme;
      this.#shown = theme;
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[theme]);
    });
  }
}

export const preferences = new Preferences();
