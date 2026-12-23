/** Escape already closes dialogs on a computer: this is the same for the button of the phone. */
export function closeTopDialog(): boolean {
  // One dialog opens from inside another, so the last one is on top.
  const top = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].at(-1);
  if (!top) return false;
  // WebView learnt requestClose() in version 134.
  if ('requestClose' in top) top.requestClose();
  else (top as HTMLDialogElement).close();
  return true;
}

/** MainActivity asks with this event, and goes back by itself when nobody cancels it. */
export function listenToBackButton(): void {
  addEventListener('gamebox:back', (event) => {
    if (closeTopDialog()) event.preventDefault();
  });
}
