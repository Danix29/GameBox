import { afterEach, describe, expect, it, vi } from 'vitest';
import { fitLabels, fitScale } from '../src/lib/fit-labels.ts';

describe('names of the bottom navigation', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keep their size while the widest one fits', () => {
    expect(fitScale(59, [50, 29, 50])).toBe(1);
    expect(fitScale(54, [50])).toBe(1);
    expect(fitScale(59, [])).toBe(1);
  });
  it('shrink just enough when the phone enlarges the text', () => {
    expect(fitScale(59, [57, 34])).toBeCloseTo(55 / 57);
    expect(100 * fitScale(59, [100])).toBeCloseTo(55);
  });
  it('leave the size alone while the row is not on the screen', () => {
    expect(fitScale(0, [50])).toBe(1);
    expect(fitScale(0, [0, 0])).toBe(1);
  });

  it('writes only when the size has to change, and stops when it closes', async () => {
    let width = 50;
    let onResize = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal('document', { fonts: { status: 'loading', ready: Promise.resolve() } });
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { onResize = callback; }
      observe = vi.fn(() => onResize());
      unobserve = vi.fn();
      disconnect = disconnect;
    });
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => (callback(), 7));
    const cancel = vi.fn();
    vi.stubGlobal('cancelAnimationFrame', cancel);
    let fit = '';
    const set = vi.fn((_: string, value: string) => (fit = value));
    const row = {
      isConnected: true,
      style: { setProperty: set, getPropertyValue: () => fit },
      querySelector: () => ({ clientWidth: 59 }),
      // What the browser measures already carries the size of the letters.
      querySelectorAll: () => [{ getBoundingClientRect: () => ({ width: width * (Number(fit) || 1) }) }],
    } as unknown as HTMLElement;
    const stop = fitLabels(row);
    await Promise.resolve();
    expect(set).not.toHaveBeenCalled();
    width = 110;
    onResize();
    expect(fit).toBe('0.500');
    onResize();
    expect(set).toHaveBeenCalledOnce();
    width = 50;
    onResize();
    expect(fit).toBe('1.000');
    stop();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(cancel).toHaveBeenLastCalledWith(7);
  });
});
