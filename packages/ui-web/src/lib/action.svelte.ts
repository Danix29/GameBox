import { toUserMessage, UserError } from './errors.ts';

/** Busy and error state for one button or form. Ignores clicks while a run is in flight. */
export class Action {
  busy = $state(false);
  error = $state('');

  async run(task: () => Promise<void>): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    this.error = '';
    try {
      await task();
      return true;
    } catch (error) {
      // Something typed wrong is not a fault of the app.
      if (!(error instanceof UserError)) console.error(error);
      this.error = toUserMessage(error);
      return false;
    } finally {
      this.busy = false;
    }
  }
}
