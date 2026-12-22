/** Ignores wildcards and malformed entries, so a typo never opens the function. As in worker-proxy. */
export const parseAllowedOrigins = (raw: string | undefined): ReadonlySet<string> =>
  new Set(
    (raw ?? '')
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => {
        const url = URL.parse(entry);
        return url !== null && /^https?:$/.test(url.protocol) && url.origin === entry;
      }),
  );
