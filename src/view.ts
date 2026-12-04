/**
 * Pages for the glasses. The whole display is one composed bitmap (see hud.ts) pushed
 * as four tiles, plus one invisible full-screen text container that captures the touch
 * events. No system text anywhere: the HUD draws its own type.
 */
import type { State } from './store';
import { H, W, hudScene, type HudCursor } from './hud';

export interface TextBox {
  x: number;
  y: number;
  w: number;
  h: number;
  name: string;
  content: string;
  capture?: boolean;
}

export interface ImageBox {
  x: number;
  y: number;
  w: number;
  h: number;
  name: string;
  /** base64 RGBA PNG matching w x h exactly (the host decodes encoded images only). */
  data: string;
}

export interface ListBox {
  x: number;
  y: number;
  w: number;
  h: number;
  name: string;
  items: string[];
}

export interface Page {
  texts: TextBox[];
  images?: ImageBox[];
  list?: ListBox;
  menu?: { id: number; name: string }[];
}

export const TILE_W = 288;
export const TILE_H = 144;

/**
 * Builds the page for a state. tiles are the four 288x144 base64 PNGs from encodeTiles;
 * tests may omit them (the container layout is the same minus the image data).
 */
export function render(s: State, cursor: HudCursor = {}, tiles: string[] = []): Page {
  void hudScene(s, cursor); // the scene is composed by the caller; render only packs tiles
  return {
    texts: [{ name: 'capture', x: 0, y: 0, w: W, h: H, content: ' ', capture: true }],
    images: tiles.map((data, i) => ({
      name: `tile${i}`,
      x: (i % 2) * TILE_W,
      y: Math.floor(i / 2) * TILE_H,
      w: TILE_W,
      h: TILE_H,
      data,
    })),
  };
}
