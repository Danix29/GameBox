<script lang="ts">
  import { isReduced } from '../../lib/spring.ts';
  import { WHEEL_COLORS } from '../../lib/tiebreak.ts';

  const {
    value,
    sides,
    index = 0,
    isDropped = false,
  }: { value: number; sides: number; index?: number; isDropped?: boolean } = $props();

  /** Silhouette of each die seen from the front. */
  const SHAPES: Readonly<Record<number, string>> = {
    2: 'circle(50%)',
    3: 'polygon(50% 4%, 98% 92%, 2% 92%)',
    4: 'polygon(50% 4%, 98% 92%, 2% 92%)',
    8: 'polygon(50% 0, 96% 50%, 50% 100%, 4% 50%)',
    10: 'polygon(50% 0, 98% 42%, 50% 100%, 2% 42%)',
    12: 'polygon(50% 0, 98% 36%, 80% 96%, 20% 96%, 2% 36%)',
    20: 'polygon(50% 0, 94% 25%, 94% 75%, 50% 100%, 6% 75%, 6% 25%)',
    100: 'circle(50%)',
  };
  /** Cells of a 3 x 3 grid with a dot. */
  const PIPS: readonly (readonly number[])[] = [[], [4], [2, 6], [2, 4, 6], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];

  const color = $derived(WHEEL_COLORS[index % WHEEL_COLORS.length] ?? WHEEL_COLORS[0]);

  /** Tumbles when it appears. The number is already decided. */
  function tumble(element: HTMLElement) {
    if (isReduced()) return;
    element.animate(
      [
        { transform: `translate3d(${index % 2 ? 40 : -40}px, -90px, 0) rotate(${index % 2 ? 420 : -420}deg)`, opacity: 0 },
        { transform: 'translate3d(0, 0, 0) rotate(20deg)', opacity: 1, offset: 0.6 },
        { transform: 'translate3d(0, -12px, 0) rotate(-8deg)', offset: 0.78 },
        { transform: 'none' },
      ],
      { duration: 520 + Math.min(index, 10) * 30, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' },
    );
  }
</script>

<span class={['die', { 'is-dropped': isDropped }]} {@attach tumble}>
  <span
    class="face"
    style:background={color.face}
    style:color={color.ink}
    style:clip-path={SHAPES[sides] ?? 'inset(0 round 18%)'}
    style:padding-top={sides === 4 || sides === 3 ? '28%' : '0'}
  >
    {#if sides === 6}
      <span class="pips" aria-hidden="true">
        {#each { length: 9 }, cell (cell)}<span class={{ pip: PIPS[value]?.includes(cell) }}></span>{/each}
      </span>
      <span class="sr-only">{value}</span>
    {:else if sides === 2}
      <span class="side">{value === 1 ? 'Cara' : 'Cruz'}</span>
    {:else}
      {value}
    {/if}
  </span>
</span>

<style>
  .die {
    display: inline-block;
    width: var(--die, 4rem);
    height: var(--die, 4rem);
  }

  .is-dropped {
    opacity: 0.35;
  }

  .face {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    font-size: calc(var(--die, 4rem) * 0.36);
    font-weight: 700;
    line-height: 1;
  }

  .side {
    font-size: 0.72em;
  }

  .pips {
    display: grid;
    grid-template: repeat(3, 1fr) / repeat(3, 1fr);
    width: 64%;
    height: 64%;
  }

  .pips > span {
    place-self: center;
    width: 62%;
    height: 62%;
    border-radius: 50%;
  }

  .pip {
    background: currentcolor;
  }
</style>
