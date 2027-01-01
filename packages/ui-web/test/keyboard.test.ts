import { afterEach, describe, expect, it, vi } from 'vitest';
import { hideKeyboard } from '../src/lib/keyboard.ts';

class FakeInput {
  blur = vi.fn();
}
const focus = (activeElement: unknown) => {
  vi.stubGlobal('HTMLInputElement', FakeInput);
  vi.stubGlobal('document', { activeElement });
};
afterEach(() => vi.unstubAllGlobals());

describe('hideKeyboard', () => {
  it('leaves the field someone was writing in', () => {
    const input = new FakeInput();
    focus(input);
    hideKeyboard();
    expect(input.blur).toHaveBeenCalledOnce();
  });
  it('does not take the focus from a button', () => {
    const button = { blur: vi.fn() };
    focus(button);
    hideKeyboard();
    expect(button.blur).not.toHaveBeenCalled();
  });
});
