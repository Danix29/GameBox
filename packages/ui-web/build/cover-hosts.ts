const STEAM = [
  'cdn.akamai',
  'cdn.cloudflare',
  'shared.akamai',
  'shared.cloudflare',
  'shared.fastly',
].map((name) => `https://${name}.steamstatic.com`);

/** They answer with CORS headers, so the browser can check and measure each image. */
export const CORS_COVER_ORIGINS = [...STEAM, 'https://images.igdb.com'];
/** No CORS headers: the browser counts every image as several MB of storage. */
export const OPAQUE_COVER_ORIGIN = 'https://cf.geekdo-images.com';

/** Same hosts that the database and packages/core accept as cover addresses. */
export const COVER_ORIGINS = [...CORS_COVER_ORIGINS, OPAQUE_COVER_ORIGIN];
