<script lang="ts">
  import { shuffle } from '@gamebox/core/random';
  import Chip from '../../lib/components/Chip.svelte';
  import NameList from '../../lib/components/NameList.svelte';
  import SoundButton from '../../lib/components/SoundButton.svelte';
  import ToolHeader from '../../lib/components/ToolHeader.svelte';
  import { effects } from '../../lib/effects.svelte.ts';
  import { readNames, saveNames } from '../../lib/names.ts';
  import { pickIndex, WHEEL_COLORS } from '../../lib/tiebreak.ts';
  import { FingerPicker, FINGERS_MIN, HOLD_MS, type Finger } from './fingers.ts';

  let mode = $state<'touch' | 'list'>(matchMedia('(pointer: coarse)').matches ? 'touch' : 'list');
  let names = $state.raw<string[]>([]);
  let order = $state.raw<readonly string[]>([]);
  const ready = readNames().then((known) => (names = known));

  let fingers = $state.raw<readonly Finger[]>([]);
  let winnerId = $state<number | null>(null);
  // Not reactive on purpose: a finger moves its own circle and nothing is rendered again.
  const places: Record<number, { x: number; y: number }> = {};
  const circles: Record<number, HTMLElement | undefined> = {};

  const picker = new FingerPicker(pickIndex, () => {
    if (picker.winnerId !== null && winnerId === null) effects.play('match');
    [fingers, winnerId] = [picker.fingers, picker.winnerId];
  });
  $effect(() => () => picker.close());

  const colorOf = ({ color }: Finger) => WHEEL_COLORS[color % WHEEL_COLORS.length] ?? WHEEL_COLORS[0];

  function place(event: PointerEvent & { currentTarget: HTMLElement }) {
    const { left, top } = event.currentTarget.getBoundingClientRect();
    const spot = { x: event.clientX - left, y: event.clientY - top };
    places[event.pointerId] = spot;
    const circle = circles[event.pointerId];
    if (circle && winnerId === null) circle.style.transform = `translate3d(${spot.x}px, ${spot.y}px, 0)`;
  }

  function onpointerdown(event: PointerEvent & { currentTarget: HTMLElement }) {
    event.preventDefault();
    place(event);
    picker.down(event.pointerId);
    effects.play('tap');
  }

  const follow = (id: number) => (element: HTMLElement) => {
    circles[id] = element;
    return () => {
      circles[id] = undefined;
    };
  };

  function choose() {
    // The order of play, with the same chance for everyone.
    const seats = names.map((name, index) => name.trim() || `Jugador ${index + 1}`);
    order = shuffle(seats, () => pickIndex(2 ** 30) / 2 ** 30);
    void saveNames(seats);
    effects.play('match');
  }
</script>

<ToolHeader title="¿Quién empieza?" area="mesa"><SoundButton /></ToolHeader>

<div class="mb-4 flex flex-wrap gap-2" role="group" aria-label="Cómo elegir">
  <Chip pressed={mode === 'touch'} onclick={() => (mode = 'touch')}>Con los dedos</Chip>
  <Chip pressed={mode === 'list'} onclick={() => (mode = 'list')}>Con una lista</Chip>
</div>

{#if mode === 'touch'}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="pad"
    {onpointerdown}
    onpointermove={place}
    onpointerup={(event) => picker.up(event.pointerId)}
    onpointercancel={(event) => picker.up(event.pointerId)}
    onpointerleave={(event) => picker.up(event.pointerId)}
    oncontextmenu={(event) => event.preventDefault()}
  >
    <p class={['message', { 'is-aside': fingers.length > 0 }]} role="status">
      <span>
      {#if winnerId !== null}
        ¡Empieza este dedo!
      {:else if fingers.length >= FINGERS_MIN}
        No os mováis…
      {:else}
        Poned cada uno un dedo aquí y mantenedlo
      {/if}
      </span>
    </p>
    {#each fingers as finger (finger.id)}
      {const color = $derived(colorOf(finger))}
      <span
        class={['finger', { 'is-winner': winnerId === finger.id, 'is-loser': winnerId !== null && winnerId !== finger.id }]}
        style:transform="translate3d({places[finger.id]?.x ?? 0}px, {places[finger.id]?.y ?? 0}px, 0)"
        style:--color={color.face}
        style:--hold="{HOLD_MS}ms"
        aria-hidden="true"
        {@attach follow(finger.id)}
      >
        {#if fingers.length >= FINGERS_MIN && winnerId === null}
          {#key fingers}<span class="ring"></span>{/key}
        {/if}
        <span class="dot"></span>
      </span>
    {/each}
  </div>
  <p class="hint mt-3">Según el móvil caben entre 5 y 10 dedos. Si sois más, usad la lista.</p>
{:else}
  {#await ready then}
    <div class="grid gap-4 md:grid-cols-2 md:items-start">
      <section class="panel"><NameList {names} min={2} onchange={(next) => (names = next)} /></section>
      <section class="grid gap-4" aria-live="polite">
        <button type="button" class="btn min-h-16 text-xl" onclick={choose}>{order.length === 0 ? 'Elegir' : 'Elegir otra vez'}</button>
        {#key order}
          {#if order[0] !== undefined}
            <div class="chosen">
              <p class="font-semibold">Empieza</p>
              <p class="font-display text-4xl font-bold break-words">{order[0]}</p>
            </div>
            <ol class="panel grid gap-1.5" start="2">
              {#each order.slice(1) as name, index (index)}
                <li class="flex gap-3"><span class="w-7 flex-none text-right font-display font-semibold">{index + 2}.</span><span class="min-w-0 break-words">{name}</span></li>
              {/each}
            </ol>
          {/if}
        {/key}
      </section>
    </div>
  {/await}
{/if}

<style>
  .pad {
    position: relative;
    height: min(62dvh, 40rem);
    overflow: hidden;
    border: 3px dashed var(--line);
    border-radius: 2rem;
    background: var(--ground);
    /* Every finger is ours: no scroll, no zoom, no selection. */
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    contain: strict;
  }

  .message {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 2rem;
    font-family: var(--font-display);
    font-size: 1.5rem;
    font-weight: 600;
    text-align: center;
    pointer-events: none;
  }

  /* Readable with the hands on top of it. */
  .message.is-aside {
    z-index: 1;
    place-items: start center;
    padding: 0.75rem;
    font-size: 1.125rem;
  }

  .is-aside span {
    padding: 0.375rem 1rem;
    border-radius: 2rem;
    background: var(--surface);
  }

  .finger {
    position: absolute;
    top: 0;
    left: 0;
    pointer-events: none;
    will-change: transform;
  }

  .dot,
  .ring {
    position: absolute;
    top: -3.5rem;
    left: -3.5rem;
    width: 7rem;
    height: 7rem;
    border-radius: 50%;
  }

  .dot {
    background: var(--color);
    transition:
      transform 320ms cubic-bezier(0.2, 0.9, 0.3, 1.2),
      opacity 240ms;
  }

  .ring {
    border: 6px solid var(--color);
    animation: close-in var(--hold) linear both;
  }

  .is-winner .dot {
    transform: scale(1.7);
  }

  .is-loser .dot {
    opacity: 0;
    transform: scale(0.4);
  }

  @keyframes close-in {
    from {
      opacity: 0.2;
      transform: scale(1.9);
    }
  }

  .chosen {
    padding: 1.25rem;
    border-radius: 1.5rem;
    background: var(--yellow);
    color: #1b1f4b;
    text-align: center;
    animation: land 260ms cubic-bezier(0.2, 0.9, 0.3, 1.2);
  }

  @keyframes land {
    from {
      opacity: 0;
      transform: scale(0.92);
    }
  }
</style>
