/**
 * An open dialog leaves everything outside of it covered and out of reach, and YouTube does not
 * let its video be covered. So the player moves into the dialog and comes back afterwards.
 */
const dialogs: HTMLElement[] = [];
let dock: { node: HTMLElement; home: HTMLElement } | null = null;

function place(): void {
  const host = dialogs.at(-1) ?? dock?.home;
  if (!dock || !host || dock.node.parentNode === host) return;
  // Any other way of moving an iframe reloads it. Where this is missing, the player stays behind.
  if (typeof host.moveBefore === 'function') host.moveBefore(dock.node, null);
}

export function enterDialog(dialog: HTMLElement): void {
  dialogs.push(dialog);
  place();
}

/** Call it while the dialog is still in the page: a video that leaves the page starts again. */
export function leaveDialog(dialog: HTMLElement): void {
  const index = dialogs.indexOf(dialog);
  if (index < 0) return;
  dialogs.splice(index, 1);
  place();
}

export function placeDock(node: HTMLElement): () => void {
  if (!node.parentElement) return () => undefined;
  dock = { node, home: node.parentElement };
  place();
  return () => {
    dock = null;
    // Svelte looks for it where it was born, and it may be in a dialog.
    node.remove();
  };
}
