import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as z from 'zod/mini';
import type { Logic } from '../src/lib/board.svelte.ts';
import { GREETING_MS, Replica } from '../src/lib/live/replica.ts';

interface State { total: number; log: string[]; since: number }
type Action = { add: number };
const logic: Logic<State, Action> = {
  state: z.object({ total: z.number(), log: z.array(z.string()), since: z.number() }),
  action: z.object({ add: z.number() }),
  play: (state, { add }, { by }) => ({ ...state, total: state.total + add, log: [...state.log, by] }),
  shift: (state, ms) => ({ ...state, since: state.since + ms }),
};
const EMPTY: State = { total: 0, log: [], since: 1000 };

/** Several phones and a network that can lose messages. */
class Net {
  phones = new Map<string, Replica<State, Action>>();
  seen = new Map<string, State | null>();
  sent: { from: string; event: string; payload: Record<string, unknown> }[] = [];
  loses: (event: string, from: string, to: string) => boolean = () => false;
  constructor(readonly seats: string[]) {}
  join(id: string, saved?: { state: State; version: number }, round = 1) {
    const phone = new Replica(logic, {
      me: id, round,
      send: (event, payload) => {
        this.sent.push({ from: id, event, payload });
        const copy: unknown = JSON.parse(JSON.stringify(payload));
        for (const [other, replica] of this.phones) {
          if (other !== id && !this.loses(event, id, other)) replica.receive(event, copy);
        }
      },
      onchange: (state) => this.seen.set(id, state),
    }, saved);
    this.phones.set(id, phone);
    this.people();
    phone.greet();
    this.people();
    return phone;
  }
  leave(id: string) {
    this.phones.get(id)?.close();
    this.phones.delete(id);
    this.people();
  }
  people() {
    for (const phone of this.phones.values()) phone.setPeople(this.seats, [...this.phones.keys()]);
  }
  states = () => [...this.phones.values()].map(({ state }) => state?.total);
}

let net: Net;
beforeEach(() => {
  vi.useFakeTimers();
  net = new Net(['ana', 'berto', 'carla']);
});
afterEach(() => {
  for (const phone of net.phones.values()) phone.close();
  vi.useRealTimers();
});

describe('one state on several phones', () => {
  it('reaches everyone, whoever acts', () => {
    const ana = net.join('ana');
    expect(ana.isReady).toBe(true);
    ana.replace(EMPTY);
    const berto = net.join('berto');
    expect(berto.state).toEqual(EMPTY);
    berto.play({ add: 2 });
    ana.play({ add: 3 });
    expect(net.states()).toEqual([5, 5]);
    expect(ana.state?.log).toEqual(['berto', 'ana']);
    expect(ana.isAuthority && !berto.isAuthority).toBe(true);
  });

  it('shows my own change before the answer arrives, and insists if it got lost', () => {
    const ana = net.join('ana');
    ana.replace(EMPTY);
    const berto = net.join('berto');
    vi.advanceTimersByTime(GREETING_MS);
    net.loses = (event) => event === 'action';
    berto.play({ add: 1 });
    berto.play({ add: 1 });
    expect([ana.state?.total, berto.state?.total, net.seen.get('berto')?.total]).toEqual([0, 2, 2]);
    net.loses = () => false;
    vi.advanceTimersByTime(2000);
    expect(net.states()).toEqual([2, 2]);
  });

  it('counts an action once when only the answer got lost', () => {
    const ana = net.join('ana');
    ana.replace(EMPTY);
    const berto = net.join('berto');
    net.loses = (event) => event === 'state';
    berto.play({ add: 4 });
    net.loses = () => false;
    vi.advanceTimersByTime(2000);
    expect(net.states()).toEqual([4, 4]);
    vi.advanceTimersByTime(10_000);
    expect(net.states()).toEqual([4, 4]);
  });

  it('goes on when whoever decides leaves, and does not go back when they return', () => {
    const ana = net.join('ana');
    ana.replace(EMPTY);
    const berto = net.join('berto');
    const carla = net.join('carla');
    vi.advanceTimersByTime(GREETING_MS);
    net.leave('ana');
    carla.play({ add: 7 });
    expect(berto.isAuthority).toBe(true);
    expect(net.states()).toEqual([7, 7]);
    // Comes back with what their phone had saved.
    const back = net.join('ana', { state: EMPTY, version: 1 });
    expect(back.state?.total).toBe(7);
    back.play({ add: 1 });
    expect(net.states()).toEqual([8, 8, 8]);
  });

  it('lets the second one answer when the first says nothing', () => {
    net.join('ana').replace(EMPTY);
    net.join('berto');
    vi.advanceTimersByTime(GREETING_MS);
    net.loses = (_, from) => from === 'ana';
    const carla = net.join('carla');
    expect(carla.state).toBeNull();
    vi.advanceTimersByTime(300);
    expect(carla.state).toEqual(EMPTY);
  });

  it('settles a tie in favor of whoever sat down first', () => {
    const ana = net.join('ana');
    const berto = net.join('berto');
    vi.advanceTimersByTime(GREETING_MS);
    net.loses = () => true;
    ana.replace({ ...EMPTY, total: 10 });
    berto.replace({ ...EMPTY, total: 20 });
    net.loses = () => false;
    berto.greet();
    expect(net.states()).toEqual([10, 10]);
  });

  it('translates moments from one clock to another', () => {
    const ana = net.join('ana');
    ana.replace(EMPTY);
    const { payload } = net.sent.findLast(({ event }) => event === 'state') ?? { payload: {} };
    const berto = net.join('berto');
    berto.receive('state', { ...payload, v: 9, at: Date.now() - 500 });
    expect(berto.state?.since).toBe(1500);
  });

  it('ignores anything that is not what it should be', () => {
    const ana = net.join('ana');
    ana.play({ add: 1 });
    expect(ana.state).toBeNull();
    ana.replace(EMPTY);
    const state = { r: 1, v: 50, by: 'x', at: Date.now(), acks: [], s: EMPTY };
    const bad: [string, unknown][] = [
      ['state', null], ['state', { ...state, s: { total: '1' } }], ['state', { ...state, r: 2 }],
      ['state', { ...state, v: -1 }], ['action', { r: 1, id: 'a', by: 'x', a: { add: 'muchos' } }],
      ['action', { r: 9, id: 'a', by: 'x', a: { add: 1 } }], ['action', 7], ['hello', {}],
      ['hello', { r: 3, v: 0, by: 'x' }], ['stroke', {}],
    ];
    for (const [event, payload] of bad) ana.receive(event, payload);
    expect(ana.state).toEqual(EMPTY);
  });

  it('leaves no timers behind', () => {
    const berto = net.join('berto');
    net.join('carla');
    berto.play({ add: 1 });
    for (const phone of net.phones.values()) phone.close();
    expect(vi.getTimerCount()).toBe(0);
  });
});
