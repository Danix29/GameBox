/**
 * Keeps the screen on while something on it matters. Call from an effect: returns the function
 * that lets it sleep again. Where the device cannot, nothing happens.
 */
export function keepAwake(): () => void {
  if (!('wakeLock' in navigator)) return () => undefined;
  let isWanted = true;
  let lock: WakeLockSentinel | undefined;

  const ask = async () => {
    if (!isWanted || document.visibilityState !== 'visible') return;
    try {
      const granted = await navigator.wakeLock.request('screen');
      // It may have stopped mattering while the system was answering.
      if (isWanted) lock = granted;
      else await granted.release();
    } catch (error) {
      console.warn('The screen may turn itself off', error);
    }
  };
  // The system takes it away when the app goes to the background.
  const onReturn = () => void ask();
  document.addEventListener('visibilitychange', onReturn);
  void ask();

  return () => {
    isWanted = false;
    document.removeEventListener('visibilitychange', onReturn);
    lock?.release().catch(() => undefined);
  };
}
