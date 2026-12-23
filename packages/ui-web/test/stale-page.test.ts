import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeTopDialog, listenToBackButton } from '../src/lib/native/back.ts';
import { reloadWhenStale } from '../src/lib/service-worker.ts';

const MINUTE = 60_000;

describe('a page older than its files', () => {
  let page: EventTarget;
  let worker: EventTarget & { controller: object | null };
  let user: { hasBeenActive: boolean };
  let network: { onLine: boolean };
  const reload = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 23) });
    reload.mockClear();
    page = new EventTarget();
    worker = Object.assign(new EventTarget(), { controller: {} });
    user = { hasBeenActive: false };
    network = { onLine: true };
    const memory = new Map<string, string>();
    vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
    vi.stubGlobal('location', { reload });
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, value),
    });
    vi.stubGlobal('navigator', {
      serviceWorker: worker,
      userActivation: user,
      get onLine() { return network.onLine; },
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const takeControl = () => worker.dispatchEvent(new Event('controllerchange'));
  const missFile = () => page.dispatchEvent(new Event('vite:preloadError'));

  it('takes the new version while nobody has touched it', () => {
    reloadWhenStale();
    takeControl();
    expect(reload).toHaveBeenCalledOnce();
  });
  it('never interrupts someone, until a file is missing', () => {
    user.hasBeenActive = true;
    reloadWhenStale();
    takeControl();
    expect(reload).not.toHaveBeenCalled();
    missFile();
    expect(reload).toHaveBeenCalledOnce();
  });
  it('does not reload on the first visit, when the first worker arrives', () => {
    worker.controller = null;
    reloadWhenStale();
    takeControl();
    expect(reload).not.toHaveBeenCalled();
    takeControl();
    expect(reload).toHaveBeenCalledOnce();
  });
  it('does not go round in circles when the file is really gone', () => {
    reloadWhenStale();
    missFile();
    missFile();
    expect(reload).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(MINUTE + 1);
    missFile();
    expect(reload).toHaveBeenCalledTimes(2);
  });
  it('stays without a network, unless a worker can open the page', () => {
    network.onLine = false;
    worker.controller = null;
    reloadWhenStale();
    missFile();
    expect(reload).not.toHaveBeenCalled();
    worker.controller = {};
    missFile();
    expect(reload).toHaveBeenCalledOnce();
  });
  it('stays when it cannot remember that it has reloaded', () => {
    vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('blocked'); } });
    reloadWhenStale();
    missFile();
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('the back button of Android', () => {
  const dialog = () => ({ requestClose: vi.fn(), close: vi.fn() });
  const open = (...dialogs: object[]) => vi.stubGlobal('document', { querySelectorAll: () => dialogs });
  afterEach(() => void vi.unstubAllGlobals());

  it('closes only what is on top', () => {
    const [sheet, question] = [dialog(), dialog()];
    open(sheet, question);
    expect(closeTopDialog()).toBe(true);
    expect(question.requestClose).toHaveBeenCalledOnce();
    expect(sheet.requestClose).not.toHaveBeenCalled();
  });
  it('closes too in an old WebView', () => {
    const old = { close: vi.fn() };
    open(old);
    expect(closeTopDialog()).toBe(true);
    expect(old.close).toHaveBeenCalledOnce();
  });
  it('tells Android whether there was something to close', () => {
    const page = new EventTarget();
    vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
    listenToBackButton();
    // What MainActivity runs: false means «handled here».
    const press = () => page.dispatchEvent(new Event('gamebox:back', { cancelable: true }));
    open(dialog());
    expect(press()).toBe(false);
    open();
    expect(press()).toBe(true);
  });
});
