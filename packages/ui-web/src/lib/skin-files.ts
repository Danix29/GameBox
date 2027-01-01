import type { Skin } from './skins.ts';

/** Nobody downloads the clothes that they do not wear. */
const FILES: Record<Exclude<Skin, 'editorial'>, () => Promise<unknown>> = {
  shelf: () => import('../skins/shelf.css'),
  hand: () => import('../skins/hand.css'),
  billboard: () => import('../skins/billboard.css'),
  islands: () => import('../skins/islands.css'),
  pieces: () => import('../skins/pieces.css'),
  glass: () => import('../skins/glass.css'),
  showcase: () => import('../skins/showcase.css'),
  riso: () => import('../skins/riso.css'),
  cartridge: () => import('../skins/cartridge.css'),
  snack: () => import('../skins/snack.css'),
};

/** Ends when the skin can be worn at once. Fails if its sheet cannot arrive. */
export async function loadSkin(skin: Skin): Promise<void> {
  if (skin !== 'editorial') await FILES[skin]();
}
