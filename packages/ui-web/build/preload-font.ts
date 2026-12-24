import type { Plugin } from 'vite';

/** The letters of the interface. Any other is only asked for when it is needed. */
export const MAIN_FONT = /familjen-grotesk-latin-wght-normal-[\w-]+\.woff2$/;

/** Asks for the font together with the styles, instead of after reading them. */
export function preloadFontPlugin(): Plugin {
  return {
    name: 'gamebox-preload-font',
    apply: 'build',
    transformIndexHtml: (_, { bundle }) => {
      const file = Object.keys(bundle ?? {}).find((name) => MAIN_FONT.test(name));
      if (!file) throw new Error('The main font is not in the build');
      return [
        {
          tag: 'link',
          attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: `./${file}`, crossorigin: true },
          injectTo: 'head',
        },
      ];
    },
  };
}
