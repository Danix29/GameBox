<script lang="ts">
  import { CANVAS_UNITS, type Point } from '@gamebox/core/party/strokes';
  import Glyph from '../../lib/components/Glyph.svelte';
  import type { LiveTable } from '../../lib/live/table.svelte.ts';
  import { preferences } from '../../lib/preferences.svelte.ts';
  import { Drawing } from './drawing.ts';
  import { Painter, PEN_COLORS, PEN_NAMES, PEN_WIDTHS } from './painter.ts';

  const {
    performerId,
    turn,
    canDraw,
    table,
  }: {
    performerId: string;
    /** Turn of the match and card, so that late strokes never land on another drawing. */
    turn: number;
    canDraw: boolean;
    /** Null with a single phone: nobody to tell. */
    table: LiveTable | null;
  } = $props();

  let color = $state(0);
  let width = $state(1);
  let count = $state(0);
  let pad: HTMLElement;
  let canvas: HTMLCanvasElement;
  let drawing: Drawing | undefined;
  let penId: number | null = null;
  /** The page does not move while the finger draws, so it is measured once per stroke. */
  let box = new DOMRect();

  $effect(() => {
    const painter = new Painter(canvas);
    const current = new Drawing(
      performerId,
      turn,
      {
        onextend: (stroke, from) => {
          painter.extend(stroke, from);
          count = current.strokes.length;
        },
        onreset: (strokes) => {
          painter.repaint(strokes);
          count = strokes.length;
        },
      },
      (event, payload) => table?.send(event, payload),
    );
    drawing = current;
    count = 0;
    const redraw = () => {
      painter.fit();
      painter.repaint(current.strokes);
    };
    const observer = new ResizeObserver(redraw);
    observer.observe(canvas);
    $effect(() => {
      void preferences.shownTheme;
      redraw();
    });
    const stopListening = table?.listen((event, payload) => {
      if (!canDraw) current.receive(event, payload);
      // Someone has just opened the room and sees an empty sheet.
      else if (event === 'sheet' && current.strokes.length > 0) current.resend();
    });
    $effect(() => {
      if (!canDraw && table?.isConnected) table.send('sheet', {});
    });
    return () => {
      observer.disconnect();
      stopListening?.();
      current.close();
    };
  });

  // The clock is running: nobody should have to scroll to find the pens.
  $effect(() => pad.scrollIntoView({ block: 'nearest' }));

  const toPoint = ({ clientX, clientY }: { clientX: number; clientY: number }): Point => ({
    x: ((clientX - box.left) / box.width) * CANVAS_UNITS,
    y: ((clientY - box.top) / box.height) * CANVAS_UNITS,
  });

  function ondown(event: PointerEvent) {
    if (!canDraw || penId !== null || event.button !== 0) return;
    event.preventDefault();
    penId = event.pointerId;
    canvas.setPointerCapture(event.pointerId);
    box = canvas.getBoundingClientRect();
    drawing?.begin(toPoint(event), color, width);
  }
  function onmove(event: PointerEvent) {
    if (event.pointerId !== penId) return;
    // A 120 Hz screen gathers several positions between two frames: all of them count.
    const events = event.getCoalescedEvents?.() ?? [];
    drawing?.extend((events.length > 0 ? events : [event]).map(toPoint));
  }
  function onup(event: PointerEvent) {
    if (event.pointerId !== penId) return;
    penId = null;
    drawing?.end();
  }
</script>

<div bind:this={pad} class="pad grid gap-3">
  <canvas
    bind:this={canvas}
    class={{ 'is-mine': canDraw }}
    width="1000"
    height="1000"
    aria-label={canDraw ? 'Hoja para dibujar' : 'Dibujo en directo'}
    data-strokes={count}
    onpointerdown={ondown}
    onpointermove={onmove}
    onpointerup={onup}
    onpointercancel={onup}
  ></canvas>
  {#if canDraw}
    <div class="inks" role="group" aria-label="Color">
      {#each PEN_COLORS as pen, index (pen)}
        <button type="button" class="ink" style:background={pen} aria-label={PEN_NAMES[index]} aria-pressed={color === index} onclick={() => (color = index)}></button>
      {/each}
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <div class="flex gap-1.5" role="group" aria-label="Grosor">
        {#each PEN_WIDTHS as size, index (size)}
          <button type="button" class="nib" aria-label="Grosor {index + 1}" aria-pressed={width === index} onclick={() => (width = index)}>
            <span style:width="{6 + index * 6}px" style:height="{6 + index * 6}px"></span>
          </button>
        {/each}
      </div>
      <button type="button" class="btn btn-quiet ml-auto px-3" aria-label="Deshacer" disabled={count === 0} onclick={() => drawing?.undo()}><Glyph name="undo" size={20} /></button>
      <button type="button" class="btn btn-quiet px-3" disabled={count === 0} onclick={() => drawing?.clear()}>Borrar</button>
    </div>
  {/if}
</div>

<style>
  .pad {
    /* Clear of the bottom navigation. */
    scroll-margin-block: 5.5rem;
    user-select: none;
    -webkit-user-select: none;
  }

  canvas {
    display: block;
    width: 100%;
    /* Clock, word, sheet and pens fit together on a small phone. */
    max-width: min(100%, max(14rem, 100dvh - 23.75rem));
    aspect-ratio: 1;
    margin-inline: auto;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--ground);
    color: var(--ink);
  }

  .is-mine {
    cursor: crosshair;
    touch-action: none;
  }

  .inks {
    display: grid;
    grid-template-columns: repeat(8, minmax(0, 2.5rem));
    gap: 0.375rem;
  }

  .ink {
    aspect-ratio: 1;
  }

  .nib {
    width: 2.25rem;
    height: 2.25rem;
  }

  .ink,
  .nib {
    display: grid;
    place-items: center;
    border: 1px solid var(--line);
    border-radius: 50%;
    cursor: pointer;
    transition: transform 120ms ease-out;
  }

  .ink[aria-pressed='true'],
  .nib[aria-pressed='true'] {
    border-color: var(--ink);
    transform: scale(1.12);
  }

  .nib > span {
    border-radius: 50%;
    background: var(--ink);
  }
</style>
