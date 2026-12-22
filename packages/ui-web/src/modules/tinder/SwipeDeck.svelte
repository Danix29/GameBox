<script lang="ts">
  import type { TinderVoteKind } from '@gamebox/core';
  import type { Card } from './deck.ts';
  import { effects } from '../../lib/effects.svelte.ts';
  import GameCard from './GameCard.svelte';
  import {
    dragTransform,
    exitTransform,
    keyVote,
    stampOpacity,
    swipeVote,
    type Drag,
    type SwipeVote,
  } from './gesture.ts';
  import Glyph from '../../lib/components/Glyph.svelte';

  const VISIBLE = 3;
  const EXIT_MS = 260;
  const STAMPS = [
    ['yes', 'Sí'],
    ['no', 'No'],
    ['superlike', '¡Súper!'],
  ] as const;

  const {
    cards,
    vetoesLeft,
    canUndo,
    onvote,
    onundo,
  }: {
    /** What is left to vote, the current one first. */
    cards: readonly Card[];
    vetoesLeft: number;
    canUndo: boolean;
    onvote: (gameId: string, vote: TinderVoteKind) => void;
    onundo: () => void;
  } = $props();

  interface Grip extends Drag {
    pointerId: number;
    element: HTMLElement;
    stamps: Map<string, HTMLElement>;
    width: number;
    startX: number;
    startY: number;
    time: number;
    frame: number;
  }

  /** Cards already voted that are still flying away. */
  let leaving = $state.raw<readonly { card: Card }[]>([]);
  // Not reactive on purpose: a drag writes to the element and never renders the component.
  let grip: Grip | null = null;
  let top: HTMLElement | undefined;

  const stack = $derived.by(() => {
    const shown = cards.slice(0, VISIBLE);
    const gone = leaving.filter(({ card }) => !shown.some(({ game }) => game.id === card.game.id));
    return [
      ...gone.map(({ card }) => ({ card, depth: -1 })),
      ...shown.map((card, depth) => ({ card, depth })),
    ];
  });
  const current = $derived(cards[0]);

  const isReduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  function trackTop(isTop: boolean) {
    return (element: HTMLElement) => {
      if (isTop) top = element;
    };
  }

  function vote(kind: TinderVoteKind) {
    const card = current;
    if (!card || !top || (kind === 'veto' && vetoesLeft === 0)) return;
    release();
    const element = top;
    // A card taken back can leave again before it was gone for good.
    for (const animation of element.getAnimations()) animation.cancel();
    const departure = { card };
    leaving = [...leaving.filter((other) => other.card.game.id !== card.game.id), departure];
    effects.play(kind);
    onvote(card.game.id, kind);
    const isStill = isReduced();
    const exit = element.animate(
      [{ opacity: 0, ...(isStill ? {} : { transform: exitTransform(kind, element.offsetWidth) }) }],
      { duration: isStill ? 1 : EXIT_MS, easing: 'cubic-bezier(0.4, 0, 0.9, 0.6)', fill: 'forwards' },
    );
    const forget = () => {
      leaving = leaving.filter((other) => other !== departure);
      // The card may be back on top already, if the vote was taken back.
      element.style.transform = '';
      for (const stamp of element.querySelectorAll<HTMLElement>('[data-stamp]')) stamp.style.opacity = '0';
      exit.cancel();
    };
    void exit.finished.then(forget, () => undefined);
  }

  function hold(event: PointerEvent & { currentTarget: HTMLElement }) {
    if (event.button !== 0 || grip) return;
    const element = event.currentTarget;
    element.setPointerCapture(event.pointerId);
    // Catches a card that was still on its way back.
    for (const animation of element.getAnimations()) animation.cancel();
    grip = {
      pointerId: event.pointerId,
      element,
      stamps: new Map(
        [...element.querySelectorAll<HTMLElement>('[data-stamp]')].map((stamp) => [
          stamp.dataset['stamp'] ?? '',
          stamp,
        ]),
      ),
      width: element.offsetWidth,
      startX: event.clientX,
      startY: event.clientY,
      time: event.timeStamp,
      frame: 0,
      dx: 0,
      dy: 0,
      vx: 0,
      vy: 0,
    };
  }

  function move(event: PointerEvent) {
    if (grip?.pointerId !== event.pointerId) return;
    const dx = event.clientX - grip.startX;
    const dy = event.clientY - grip.startY;
    const elapsed = Math.max(1, event.timeStamp - grip.time);
    // Smoothed, because the last event before lifting the finger is often a tiny one.
    grip.vx = grip.vx * 0.4 + ((dx - grip.dx) / elapsed) * 0.6;
    grip.vy = grip.vy * 0.4 + ((dy - grip.dy) / elapsed) * 0.6;
    grip.dx = dx;
    grip.dy = dy;
    grip.time = event.timeStamp;
    grip.frame ||= requestAnimationFrame(draw);
  }

  function draw() {
    if (!grip) return;
    grip.frame = 0;
    paint(grip, grip.dx, grip.dy);
  }

  function paint({ element, stamps, width }: Grip, dx: number, dy: number) {
    element.style.transform = dragTransform(dx, dy, width);
    for (const [kind] of STAMPS) {
      const stamp = stamps.get(kind);
      if (stamp) stamp.style.opacity = String(stampOpacity(kind satisfies SwipeVote, dx, dy, width));
    }
  }

  function release(): Grip | null {
    const held = grip;
    if (held) cancelAnimationFrame(held.frame);
    grip = null;
    return held;
  }

  function drop(event: PointerEvent) {
    if (grip?.pointerId !== event.pointerId) return;
    const held = release();
    if (!held) return;
    // A finger that stopped before lifting has no momentum left.
    const isStopped = event.timeStamp - held.time > 80;
    const kind =
      event.type === 'pointerup'
        ? swipeVote(isStopped ? { ...held, vx: 0, vy: 0 } : held, held.width)
        : null;
    if (kind) {
      vote(kind);
      return;
    }
    const from = dragTransform(held.dx, held.dy, held.width);
    paint(held, 0, 0);
    held.element.style.transform = '';
    if (isReduced() || (held.dx === 0 && held.dy === 0)) return;
    held.element.animate([{ transform: from }, { transform: 'none' }], {
      duration: 320,
      easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.25)',
    });
  }

  function press(event: KeyboardEvent) {
    const kind = keyVote(event);
    const target = event.target instanceof Element ? event.target : null;
    if (!kind || !current || target?.closest('input, select, textarea, dialog')) return;
    event.preventDefault();
    vote(kind);
  }
</script>

<svelte:window onkeydown={press} />

<div class="grid gap-3">
  <p class="sr-only" aria-live="polite">{current ? `Carta: ${current.game.title}` : ''}</p>
  <div class="stack">
    {#each stack as { card, depth } (card.game.id)}
      <div
        class="slot"
        style:z-index={VISIBLE - depth}
        style:transform={depth > 0 ? `translateY(${depth * 12}px) scale(${1 - depth * 0.05})` : 'none'}
        aria-hidden={depth !== 0}
        inert={depth !== 0}
      >
        <!-- The buttons and the keyboard do the same as dragging. -->
        <div
          class={['draggable', { 'is-top': depth === 0 }]}
          role="presentation"
          {@attach trackTop(depth === 0)}
          onpointerdown={hold}
          onpointermove={move}
          onpointerup={drop}
          onpointercancel={drop}
          ondragstart={(event) => event.preventDefault()}
        >
          <GameCard {card} />
          {#each STAMPS as [kind, label] (kind)}
            <span class="stamp {kind}" data-stamp={kind} aria-hidden="true">{label}</span>
          {/each}
        </div>
      </div>
    {/each}
  </div>

  <div class="votes" role="group" aria-label="Tu voto">
    <button type="button" class="vote [--face:var(--red)]" disabled={!current} aria-keyshortcuts="ArrowLeft" onclick={() => vote('no')}>
      <Glyph name="no" size={26} />No
    </button>
    <button
      type="button"
      class="vote is-small [--face:#3d4380]"
      disabled={!current || vetoesLeft === 0}
      aria-keyshortcuts="V"
      aria-label="Vetar. Te {vetoesLeft === 1 ? 'queda 1 veto' : `quedan ${vetoesLeft} vetos`}"
      onclick={() => vote('veto')}
    >
      <Glyph name="veto" size={22} />Veto ({vetoesLeft})
    </button>
    <button
      type="button"
      class="vote is-small [--face:var(--blue)]"
      disabled={!current}
      aria-keyshortcuts="ArrowUp"
      onclick={() => vote('superlike')}
    >
      <Glyph name="superlike" size={22} />Súper
    </button>
    <button type="button" class="vote [--face:var(--green)]" disabled={!current} aria-keyshortcuts="ArrowRight" onclick={() => vote('yes')}>
      <Glyph name="yes" size={26} />Sí
    </button>
  </div>
  <div class="flex min-h-(--control) items-center justify-between gap-3">
    <p class="hint hidden md:block">Teclado: ← no, → sí, ↑ súper, V veto</p>
    <button type="button" class="btn btn-quiet ml-auto" disabled={!canUndo} onclick={onundo}>
      <Glyph name="undo" size={18} />Cambiar el último
    </button>
  </div>
</div>

<style>
  .stack {
    position: relative;
    /* What is left of the screen, so that the buttons are always in view. */
    height: clamp(17rem, calc(100dvh - 23.5rem), 34rem);
    /* Room for the cards behind, which peek out below. */
    margin-bottom: 1.25rem;
  }

  .slot {
    position: absolute;
    inset: 0;
    transition: transform 220ms cubic-bezier(0.2, 0.9, 0.3, 1.1);
  }

  .draggable {
    position: relative;
    height: 100%;
    user-select: none;
    -webkit-user-select: none;
  }

  .draggable.is-top {
    cursor: grab;
    /* Every direction means something here, so the page does not scroll from the card. */
    touch-action: none;
    will-change: transform;
  }

  .draggable.is-top:active {
    cursor: grabbing;
  }

  .stamp {
    position: absolute;
    top: 2rem;
    padding: 0.125rem 0.875rem;
    border: 5px solid currentColor;
    border-radius: 1rem;
    background: var(--surface);
    font-family: var(--font-display);
    font-size: 2.25rem;
    font-weight: 700;
    opacity: 0;
    pointer-events: none;
  }

  .stamp.yes {
    left: 1.5rem;
    color: var(--green);
    transform: rotate(-14deg);
  }

  .stamp.no {
    right: 1.5rem;
    color: var(--red);
    transform: rotate(14deg);
  }

  .stamp.superlike {
    top: auto;
    bottom: 5rem;
    left: 50%;
    color: var(--blue);
    transform: translateX(-50%) rotate(-6deg);
  }

  .votes {
    display: grid;
    grid-template-columns: 1.25fr 1fr 1fr 1.25fr;
    gap: 0.625rem;
  }

  .vote {
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 0.125rem;
    min-height: 4.25rem;
    border-radius: 1.125rem;
    background: var(--face);
    color: #ffffff;
    font-family: var(--font-display);
    font-weight: 600;
    cursor: pointer;
    box-shadow: 0 5px 0 color-mix(in srgb, var(--face), #000 35%);
    transition: transform 120ms ease-out;
  }

  .vote.is-small {
    font-size: 0.875rem;
  }

  .vote:active:not(:disabled) {
    transform: translateY(4px);
  }

  .vote:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
</style>
