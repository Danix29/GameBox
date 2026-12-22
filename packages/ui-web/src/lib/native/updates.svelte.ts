import { evaluateDesktopUpdate, evaluateUpdateDecision, type DesktopUpdateDecision, type UpdateDecision } from '@gamebox/core';
import { UserError } from '../errors.ts';
import * as android from './android.ts';
import * as desktop from './desktop.ts';
import { nativeErrorCode, toNativeError } from './errors.ts';
import { runtime } from './runtime.ts';

export const APP_VERSION: string = import.meta.env.VITE_APP_VERSION;

type Decision = UpdateDecision | DesktopUpdateDecision;

/** Anything that is not JSON fails the validation of the manifest later. */
function parseManifest(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function decide(): Promise<Decision> {
  try {
    if (runtime === 'desktop') return evaluateDesktopUpdate(APP_VERSION, parseManifest(await desktop.readManifest()));
    const [text, versionCode] = await Promise.all([android.readManifest(), android.nativeVersionCode()]);
    return evaluateUpdateDecision(APP_VERSION, versionCode, parseManifest(text));
  } catch (error) {
    // The repository has no release yet.
    if (nativeErrorCode(error) === 'not_published') return { action: 'none' };
    throw toNativeError(error);
  }
}

/** Looks for new versions in GitHub Releases. It only installs when someone asks for it. */
class Updates {
  /** Null until the first successful check. */
  decision = $state.raw<Decision | null>(null);
  progress = $state<number | null>(null);

  async check(): Promise<void> {
    if (!navigator.onLine) throw new UserError('No tienes conexión. GameBox sigue funcionando con la versión que ya tienes.');
    this.decision = await decide();
  }

  async install(): Promise<void> {
    const { decision } = this;
    if (decision?.action !== 'ota' && decision?.action !== 'native') return;
    this.progress = 0;
    const onprogress = (percent: number) => (this.progress = percent);
    try {
      await (decision.action === 'ota' ? android.applyInterface : android.installApp)(decision, onprogress);
    } catch (error) {
      throw decision.action === 'ota' && !nativeErrorCode(error)
        ? new UserError('No se ha podido instalar la nueva versión. Sigues con la que tenías.')
        : toNativeError(error);
    } finally {
      this.progress = null;
    }
  }
}

export const updates = new Updates();
