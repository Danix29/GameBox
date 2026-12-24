/** Once the browser has nothing better to do, or after `timeout` anyway. */
export const whenIdle = (timeout = 2000): Promise<void> =>
  new Promise((resolve) => {
    // Safari does not have it.
    if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout });
    else setTimeout(resolve);
  });
