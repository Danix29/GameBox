/** Not in the DOM types: only Chromium has it. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** The browser offers to install the web once, early, and only to whoever is listening. */
class Install {
  #offer = $state.raw<InstallPromptEvent | null>(null);
  readonly isOffered = $derived(this.#offer !== null);

  listen(): void {
    addEventListener('beforeinstallprompt', (event) => {
      // It is offered where it makes sense, and not on top of what someone is doing.
      event.preventDefault();
      this.#offer = event as InstallPromptEvent;
    });
    addEventListener('appinstalled', () => (this.#offer = null));
  }

  async ask(): Promise<void> {
    const offer = this.#offer;
    // Each offer works once.
    this.#offer = null;
    await offer?.prompt();
  }
}

export const install = new Install();
