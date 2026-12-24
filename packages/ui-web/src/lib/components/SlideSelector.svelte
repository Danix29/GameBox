<script lang="ts" generics="T extends string">
  import { untrack } from 'svelte';
  import { fitLabels } from '../fit-labels.ts';
  import { CALM, springHome, Tracker, type Motion } from '../spring.ts';

  interface Option {
    value: T;
    label: string;
    /** Path of a 24x24 icon. */
    icon?: string;
  }
  const {
    label,
    options,
    value,
    onchange,
    disabled = false,
  }: {
    label: string;
    options: readonly Option[];
    value: T;
    onchange: (value: T) => void;
    disabled?: boolean;
  } = $props();

  const DRAG_FROM_PX = 5;
  const MOMENTUM_S = 0.12;
  const name = $props.id();
  const index = $derived(Math.max(0, options.findIndex((option) => option.value === value)));

  let track: HTMLElement;
  let thumb: HTMLElement;
  // Not reactive on purpose: a drag writes to the element and never renders the component.
  let shown = -1;
  let motion: Motion | null = null;
  let speed = 0;
  let grip: { id: number; startX: number; from: number; at: number; cell: number; isDragging: boolean; tracker: Tracker } | null = null;

  const cell = () => thumb.offsetWidth;
  const place = (position: number) => `translate3d(${position}px, 0, 0)`;

  /** Takes the thumb from where it is, in pixels, to a cell. */
  function settle(target: number, from: number) {
    const width = cell();
    motion = springHome(thumb, { x: from - target * width, y: 0 }, { x: speed, y: 0 }, CALM, ({ x }) =>
      place(target * width + x),
    );
    // In percentages it stays in its cell when the row changes its width.
    thumb.style.transform = `translate3d(${target * 100}%, 0, 0)`;
    shown = target;
    speed = 0;
  }

  $effect(() => {
    const target = index;
    untrack(() => {
      if (shown === target) return;
      if (shown < 0) {
        thumb.style.transform = `translate3d(${target * 100}%, 0, 0)`;
        shown = target;
        return;
      }
      settle(target, grip?.isDragging ? grip.at : shown * cell() + (motion?.stop().x ?? 0));
    });
  });

  function hold(event: PointerEvent) {
    if (event.button !== 0 || grip || disabled) return;
    grip = { id: event.pointerId, startX: event.clientX, from: 0, at: 0, cell: 0, isDragging: false, tracker: new Tracker(event) };
  }

  function move(event: PointerEvent) {
    if (grip?.id !== event.pointerId) return;
    const dx = event.clientX - grip.startX;
    if (!grip.isDragging) {
      if (Math.abs(dx) < DRAG_FROM_PX) return;
      grip.isDragging = true;
      // Only now: captured from the start, a tap would never reach the option under it.
      track.setPointerCapture(event.pointerId);
      grip.startX = event.clientX;
      // Measured once: asking on every move would make the browser lay the page out each time.
      grip.cell = cell();
      grip.from = shown * grip.cell + (motion?.stop().x ?? 0);
    }
    grip.tracker.add(event);
    const last = (options.length - 1) * grip.cell;
    const free = grip.from + event.clientX - grip.startX;
    // Past the ends it gives way less and less instead of stopping dead.
    grip.at = free < 0 ? free * 0.2 : free > last ? last + (free - last) * 0.2 : free;
    thumb.style.transform = place(grip.at);
  }

  function drop(event: PointerEvent) {
    if (grip?.id !== event.pointerId) return;
    const held = grip;
    if (!held.isDragging) {
      grip = null;
      return;
    }
    speed = held.tracker.release(event).x;
    const aim = event.type === 'pointerup' ? (held.at + speed * MOMENTUM_S) / held.cell : shown;
    const target = Math.min(options.length - 1, Math.max(0, Math.round(aim)));
    const from = held.at;
    grip = null;
    settle(target, from);
    const option = options[target];
    if (option && option.value !== value) onchange(option.value);
  }
</script>

<div
  bind:this={track}
  class={['slide', { 'is-stacked': options.some(({ icon }) => icon) }]}
  role="radiogroup"
  aria-label={label}
  tabindex="-1"
  style:--n={options.length}
  {@attach fitLabels}
  onpointerdown={hold}
  onpointermove={move}
  onpointerup={drop}
  onpointercancel={drop}
>
  <span bind:this={thumb} class="thumb"></span>
  {#each options as option (option.value)}
    <label data-fit-box class={{ 'is-on': option.value === value }}>
      <input type="radio" class="sr-only" {name} {disabled} checked={option.value === value} onchange={() => onchange(option.value)} />
      {#if option.icon}
        <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d={option.icon} /></svg>
      {/if}
      <span data-fit-name>{option.label}</span>
    </label>
  {/each}
</div>

<style>
  /* The thumb is the only thing that moves. */
  .slide {
    position: relative;
    display: grid;
    grid-template-columns: repeat(var(--n), minmax(0, 1fr));
    border: 1px solid var(--edge);
    border-radius: var(--radius);
    font-size: calc(0.9375rem * var(--fit, 1));
    font-weight: 600;
    touch-action: pan-y;
    user-select: none;
    -webkit-user-select: none;
  }

  label {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
    min-height: var(--control);
    color: var(--muted);
    white-space: nowrap;
    cursor: pointer;
  }

  .is-stacked label {
    flex-direction: column;
    gap: 0.125rem;
    min-height: 3.75rem;
  }

  .is-on {
    color: var(--on-accent);
  }

  label:has(:focus-visible) {
    outline: 3px solid var(--accent-text);
    outline-offset: 3px;
  }

  .thumb {
    position: absolute;
    inset: 0 auto 0 0;
    width: calc(100% / var(--n));
    background: var(--accent);
  }

  /* A layer of its own only while a finger moves it. */
  .slide:active .thumb {
    will-change: transform;
  }
</style>
