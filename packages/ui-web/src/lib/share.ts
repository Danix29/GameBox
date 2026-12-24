import { toasts } from './toasts.svelte.ts';

export interface Shared {
  title: string;
  text: string;
  url?: string;
}

/** The share sheet of the phone, or the clipboard where there is none. */
export async function share({ title, text, url }: Shared): Promise<void> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, ...(url && { url }) });
      return;
    } catch (error) {
      // Closing the sheet without choosing is not a failure.
      if (error instanceof DOMException && error.name === 'AbortError') return;
    }
  }
  await copy(url ? `${text}\n${url}` : text);
}

export async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toasts.show('Copiado. Ya puedes pegarlo donde quieras.');
  } catch {
    toasts.show('Este navegador no deja copiar.');
  }
}
