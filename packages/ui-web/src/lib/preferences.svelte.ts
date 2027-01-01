import {
  DARK_QUERY,
  parsePreferences,
  PREFERENCES_KEY,
  shownTheme,
  themeChoice,
  type PreferenceValues,
} from './preferences-storage.ts';
import { loadSkin } from './skin-files.ts';
import { DEFAULT_SKIN, paperOf, type Skin } from './skins.ts';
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
  get skin() {
    return this.#values.skin;
  }
  /** Whether what is behind is dark. Some skins are so also in their light version. */
  get isDark() {
    return paperOf(this.skin, this.#shown).isDark;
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

  /** Changes its clothes only when they have arrived: until then it stays as it is. */
  async wear(skin: Skin): Promise<void> {
    await loadSkin(skin);
    this.update({ skin });
  }

  /** At startup. Without its files the app opens undressed, and the choice waits for another day. */
  async dress(): Promise<void> {
    try {
      await loadSkin(this.skin);
    } catch (error) {
      console.warn('The skin could not be opened', error);
      this.#values = { ...this.#values, skin: DEFAULT_SKIN };
      this.#showTheme();
    }
  }

  /** The phone may turn dark at sunset with the app open. */
  watchSystem(): void {
    matchMedia(DARK_QUERY).addEventListener('change', () => this.#showTheme());
  }

  #showTheme(): void {
    const root = document.documentElement;
    const { skin } = this.#values;
    const theme = shownTheme(this.#values, isSystemDark());
    if (root.dataset['theme'] === theme && root.dataset['skin'] === skin) return;
    paint(() => {
      const { color } = paperOf(skin, theme);
      root.dataset['theme'] = theme;
      root.dataset['skin'] = skin;
      root.style.backgroundColor = color;
      this.#shown = theme;
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
    });
  }
}

export const preferences = new Preferences();
