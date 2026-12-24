import { runtime, type Runtime } from './native/runtime.ts';

/** Inside the apps, the address of the page only means something in that device. */
const PUBLIC_WEB = 'https://danix29.github.io/GameBox/';

/** Where a friend gets the app, whatever they have. Always the published web, also from a test one. */
export const DOWNLOAD_PAGE = `${PUBLIC_WEB}#/dispositivos`;

/** A link that works for whoever receives it, wherever it was made. */
export const webLink = (hash = '', where: Runtime = runtime): string =>
  `${where === 'web' ? `${location.origin}${location.pathname}` : PUBLIC_WEB}${hash}`;
