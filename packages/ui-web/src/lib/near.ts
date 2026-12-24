/** Enough for the next ones to be ready before they are seen. */
const AHEAD_PX = 900;

/** Calls `onnear` when the element is about to be seen. */
export const whenNear = (onnear: () => void) => (element: Element) => {
  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some(({ isIntersecting }) => isIntersecting)) onnear();
    },
    { rootMargin: `0px 0px ${AHEAD_PX}px` },
  );
  observer.observe(element);
  return () => observer.disconnect();
};
