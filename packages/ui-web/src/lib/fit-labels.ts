/** Room between a name and the edge of its box, on each side. */
const MARGIN_PX = 2;

/** How much to shrink every name so that the widest one fits. Never enlarges. */
export function fitScale(boxWidth: number, nameWidths: readonly number[]): number {
  const widest = Math.max(0, ...nameWidths);
  const room = boxWidth - 2 * MARGIN_PX;
  return room > 0 && widest > room ? room / widest : 1;
}

/**
 * Phones may enlarge the text and not the boxes that hold it. Sets `--fit` on the row, for the
 * size of its names: all shrink alike, and only as much as needed.
 */
export function fitLabels(row: HTMLElement): () => void {
  let frame = 0;
  // Only the observer calls it, when the page is already laid out: measuring costs nothing then.
  const fit = () => {
    // Measured as they are now and undone with a sum: enlarging them first would draw the row twice.
    const before = Number(row.style.getPropertyValue('--fit')) || 1;
    const box = row.querySelector<HTMLElement>('[data-fit-box]');
    const names = [...row.querySelectorAll<HTMLElement>('[data-fit-name]')].map(
      (name) => name.getBoundingClientRect().width / before,
    );
    const scale = fitScale(box?.clientWidth ?? 0, names).toFixed(3);
    // Less than this nobody sees it, and following it could go on for ever.
    cancelAnimationFrame(frame);
    if (Math.abs(Number(scale) - before) <= 0.005) return;
    // In the next frame, because fitting changes the height that is being watched.
    frame = requestAnimationFrame(() => row.style.setProperty('--fit', scale));
  };
  // Also when the person comes back after changing the size of the letters: the row grows.
  const observer = new ResizeObserver(fit);
  observer.observe(row);
  if (document.fonts.status !== 'loaded') {
    void document.fonts.ready.then(() => {
      if (!row.isConnected) return;
      // Observing again measures again, also with the same size.
      observer.unobserve(row);
      observer.observe(row);
    });
  }
  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
  };
}
