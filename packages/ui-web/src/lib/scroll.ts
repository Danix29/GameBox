/** Frames that a section has to draw itself before its place is given up: about a second. */
const FRAMES_MAX = 60;

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

let isReturning = false;
/** Someone went back to a place where they had been, instead of opening it. */
export const isComingBack = (): boolean => isReturning;

/**
 * A link opens a section at the top, and going back returns to where one was. The browser cannot
 * do it alone because the sections arrive after the address changes.
 */
export function trackScroll() {
  const places = new Map<string, number>();
  let visit = 0;
  history.scrollRestoration = 'manual';
  if ('navigation' in window) {
    window.navigation.addEventListener('navigate', (event) => {
      isReturning = event.navigationType === 'traverse';
    });
  }

  return {
    leave: (address: string) => void places.set(address, scrollY),
    async enter(): Promise<void> {
      const top = isReturning ? (places.get(location.href) ?? 0) : 0;
      const current = ++visit;
      scrollTo(0, 0);
      for (let frame = 0; top > 0 && frame < FRAMES_MAX; frame += 1) {
        await nextFrame();
        // Someone has already moved on, by link or by hand.
        if (current !== visit || (frame > 0 && scrollY > 0)) return;
        if (document.documentElement.scrollHeight - innerHeight >= top) scrollTo(0, top);
      }
    },
  };
}
