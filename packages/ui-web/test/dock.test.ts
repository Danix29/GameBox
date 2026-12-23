import { describe, expect, it, vi } from 'vitest';
import { enterDialog, leaveDialog, placeDock } from '../src/lib/music/dock.ts';

/** Just what the dock uses: where each one is and who moves it. */
function box(canMove = true) {
  const self = { parentNode: null as unknown, remove: vi.fn(() => { self.parentNode = null; }) };
  const moveBefore = vi.fn((node: { parentNode: unknown }) => { node.parentNode = self; });
  return Object.assign(self, canMove && { moveBefore }) as unknown as HTMLElement;
}
function bornIn(home: HTMLElement) {
  const node = box();
  Object.assign(node, { parentNode: home, parentElement: home });
  return node;
}

describe('the player and the dialogs', () => {
  it('goes to the dialog on top and comes back when they close', () => {
    const [home, sheet, editor] = [box(), box(), box()];
    const node = bornIn(home);
    const remove = placeDock(node);
    expect(node.parentNode).toBe(home);
    enterDialog(sheet);
    enterDialog(editor);
    expect(node.parentNode).toBe(editor);
    leaveDialog(editor);
    expect(node.parentNode).toBe(sheet);
    leaveDialog(sheet);
    leaveDialog(sheet);
    expect(node.parentNode).toBe(home);
    remove();
    expect(node.parentNode).toBeNull();
  });
  it('starts inside of the dialog that was already open', () => {
    const [home, sheet] = [box(), box()];
    enterDialog(sheet);
    const node = bornIn(home);
    const remove = placeDock(node);
    expect(node.parentNode).toBe(sheet);
    remove();
    leaveDialog(sheet);
  });
  it('stays where it is when moving it would restart the video', () => {
    const home = box();
    const sheet = box(false);
    const node = bornIn(home);
    const remove = placeDock(node);
    enterDialog(sheet);
    expect(node.parentNode).toBe(home);
    leaveDialog(sheet);
    remove();
  });
});
