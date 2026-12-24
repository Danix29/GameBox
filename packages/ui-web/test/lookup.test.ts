import { afterEach, describe, expect, it, vi } from 'vitest';
import { oneOf, unique } from '../src/lib/lookup.ts';
import { greet } from '../src/lib/preconnect.ts';

afterEach(() => vi.unstubAllGlobals());

describe('lookups', () => {
  it('knows what is in a list and what is not', () => {
    const isKnown = oneOf(['a', 'b']);
    expect(['a', 'c'].map(isKnown)).toEqual([true, false]);
    expect(oneOf<string>([])('a')).toBe(false);
  });

  it('keeps the first of each one, in order', () => {
    expect(unique(['b', 'a', 'b'])).toEqual(['b', 'a']);
  });
});

describe('greet', () => {
  const head = { append: vi.fn() };

  it('opens the line with the server, without the path', () => {
    vi.stubGlobal('document', { createElement: () => ({}), head });
    greet('https://data.example/rest/v1');
    expect(head.append).toHaveBeenCalledExactlyOnceWith({
      rel: 'preconnect', href: 'https://data.example', crossOrigin: 'anonymous',
    });
  });

  it.each([undefined, '', 'not an address'])('does nothing with %s', (address) => {
    head.append.mockClear();
    greet(address);
    expect(head.append).not.toHaveBeenCalled();
  });
});
