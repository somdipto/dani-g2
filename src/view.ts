import { counts, detailActions, MENU, openItem, RAIL_APPS, visible, VOICE_ACTION, type State } from './store';
import { TILE_H, TILE_W, TILES } from './tileart';
import type { ActionItem } from './model';

/** Plain description of a G2 page (576x288, monochrome). Kept free of SDK imports so it is unit-testable. */
export interface TextBox {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  content: string;
  capture?: boolean;
}
export interface ListBox {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  items: string[];
}
export interface ImageBox {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** base64 RGBA PNG matching w x h exactly (the host decodes encoded images only). */
  data: string;
}
export interface Page {
  texts: TextBox[];
  images?: ImageBox[];
  list?: ListBox;
  menu?: { id: number; name: string }[];
}

export const W = 576;
export const H = 288;
/** The notch rail owns the right 60 px; everything else lives left of it. */
export const RAIL_W = 60;
export const MAIN_W = W - RAIL_W - 8;
const MAX_ITEM_BYTES = 63;

export function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : t.slice(0, max - 1).trimEnd() + '…';
}

/** Text containers hold at most 999 bytes; cut on a character boundary. */
export function fitBytes(text: string, max = 900): string {
  let out = text;
  while (new TextEncoder().encode(out).length > max) out = out.slice(0, -1);
  return out;
}

/** List item names are limited to 63 bytes on the glasses. */
export function listName(text: string): string {
  let out = text;
  while (new TextEncoder().encode(out).length > MAX_ITEM_BYTES) out = out.slice(0, -2) + '…';
  return out;
}

const APP_TAG: Record<string, string> = { gmail: 'MAIL', calendar: 'CAL', drive: 'DRIVE', telegram: 'TG' };
const tag = (app?: string) => (app ? (APP_TAG[app] ?? app.slice(0, 5).toUpperCase()) : 'TASK');

/**
 * The notch: a right-edge rail of icon cards, one per source, with the pending count
 * under each card. The selected source (the long-press filter) gets a double border;
 * a source with nothing waiting is dithered gray. Counts cover the whole queue, so
 * the rail never changes when a filter is on. Empty queue: no rail at all.
 */
function rail(s: State): { texts: TextBox[]; images: ImageBox[] } {
  if (!s.pending.length) return { texts: [], images: [] };
  const texts: TextBox[] = [];
  const images: ImageBox[] = [];
  RAIL_APPS.forEach((app, i) => {
    const n = s.pending.filter((p) => p.app === app).length;
    const sel = s.filter === app;
    const y = i * 70;
    images.push({
      name: `rail-${app}`,
      x: W - RAIL_W + (RAIL_W - TILE_W) / 2,
      y,
      w: TILE_W,
      h: TILE_H,
      data: TILES[i]![sel ? 'sel' : n === 0 ? 'dim' : 'on']!,
    });
    // h 36: containers shorter than 36 px render a truncation block instead (probed).
    texts.push({ name: `rail-n-${app}`, x: W - RAIL_W + (RAIL_W - 28) / 2, y: y + TILE_H + 1, w: 28, h: 36, content: String(n) });
  });
  return { texts, images };
}

function header(s: State, right = ''): TextBox {
  const c = counts(s);
  const left = `DANI · ${s.label}`;
  return {
    name: 'hdr',
    x: 0,
    y: 0,
    w: MAIN_W,
    h: 36,
    content: right ? `${left}   ${right}` : `${left}   ${c.pending} waiting`,
  };
}

/** Title, who it is from, what it answers (when known), then the draft. Four short lines fit the box. */
function detailText(item: ActionItem, note?: string): string {
  const head = `${clip(item.title, 40)}\nFrom ${clip(item.from, 30)}`;
  const body = item.context ? `They: ${clip(item.context, 70)}\nReply: ${clip(item.draft, 90)}` : clip(item.draft, 120);
  return `${head}\n${body}${note ? `\n! ${clip(note, 60)}` : ''}`;
}

export function render(s: State): Page {
  const page = renderRaw(s);
  const r = rail(s);
  const texts = [...page.texts, ...r.texts];
  return { ...page, texts: texts.map((t) => ({ ...t, content: fitBytes(t.content) })), images: r.images };
}

function renderRaw(s: State): Page {
  const item = openItem(s);
  switch (s.screen) {
    case 'offline':
      return {
        texts: [
          { name: 'hdr', x: 0, y: 0, w: MAIN_W, h: 36, content: `DANI · ${s.label}` },
          { name: 'body', x: 0, y: 44, w: MAIN_W, h: 100, content: clip(s.failure ?? 'Not connected.', 200) },
        ],
        list: { name: 'off', x: 0, y: 160, w: MAIN_W, h: 100, items: ['Try again'] },
      };
    case 'brief': {
      const c = counts(s);
      const body =
        c.pending > 0
          ? `${c.pending} action${c.pending === 1 ? '' : 's'} need your OK.\nNext: ${clip(s.pending[0]!.title, 40)}`
          : `Queue clear. ${c.done} done, ${c.skipped} skipped, ${c.rejected} rejected.`;
      return {
        texts: [header(s), { name: 'body', x: 0, y: 44, w: MAIN_W, h: 70, content: body }],
        list: {
          name: 'nav',
          x: 0,
          y: 120,
          w: MAIN_W,
          h: 150,
          items: [`Review queue (${c.pending})`, `Receipts (${s.receipts.length})`, 'Refresh'],
        },
      };
    }
    case 'queue': {
      const vis = visible(s);
      const what = s.filter ? `${tag(s.filter)} only` : 'pick one';
      return {
        texts: [header(s, what)],
        list: {
          name: 'queue',
          x: 0,
          y: 44,
          w: MAIN_W,
          h: 236,
          items: vis.length
            ? vis.map((p) => listName(`${tag(p.app)} ${clip(p.title, 44)}`))
            : [`Nothing waiting from ${tag(s.filter)}. Long-press to switch.`],
        },
      };
    }
    case 'detail': {
      if (!item) return renderRaw({ ...s, screen: 'queue' });
      return {
        texts: [
          header(s, `${s.current + 1}/${visible(s).length}`),
          {
            name: 'draft',
            x: 0,
            y: 40,
            w: MAIN_W,
            h: 112,
            content: detailText(item, s.failure),
          },
        ],
        list: { name: 'act', x: 0, y: 150, w: MAIN_W, h: 134, items: detailActions(s) },
        menu: [
          { id: MENU.approve, name: 'Approve' },
          { id: MENU.skip, name: 'Skip' },
          { id: MENU.reject, name: 'Reject' },
          ...(s.voice ? [{ id: MENU.voice, name: VOICE_ACTION }] : []),
        ],
      };
    }
    case 'listening':
      return {
        texts: [
          header(s, 'listening'),
          { name: 'body', x: 0, y: 60, w: MAIN_W, h: 160, content: `Say your reply to:\n${clip(item?.title ?? '', 44)}\n\nClick when done. Double-click cancels.`, capture: true },
        ],
      };
    case 'transcribing':
      return {
        texts: [
          header(s, 'working'),
          { name: 'body', x: 0, y: 60, w: MAIN_W, h: 160, content: 'Turning your voice into text.\n\nPlease wait.', capture: true },
        ],
      };
    case 'running':
      return {
        texts: [
          header(s, 'working'),
          { name: 'body', x: 0, y: 60, w: MAIN_W, h: 160, content: `Running: ${clip(item?.title ?? '', 44)}\n\nPlease wait.`, capture: true },
        ],
      };
    case 'receipt': {
      const r = s.last;
      const recordedOnly = r?.outcome === 'done' && r.ref.startsWith('recorded-');
      const verb = recordedOnly ? 'Recorded' : r?.outcome === 'done' ? 'Done' : r?.outcome === 'skipped' ? 'Skipped' : 'Rejected';
      return {
        texts: [
          header(s, verb),
          {
            name: 'body',
            x: 0,
            y: 50,
            w: MAIN_W,
            h: 170,
            content: `${verb}: ${clip(r?.title ?? '', 44)}\nRef ${clip(r?.ref ?? '', 40)}${recordedOnly ? '\nApproval saved. Nothing was sent.' : ''}\n\nClick to continue.`,
            capture: true,
          },
        ],
      };
    }
    case 'error':
      return {
        texts: [
          header(s, 'failed'),
          {
            name: 'body',
            x: 0,
            y: 44,
            w: MAIN_W,
            h: 120,
            content: `Did not run: ${clip(item?.title ?? '', 40)}\n${clip(s.failure ?? 'Unknown error', 90)}`,
          },
        ],
        list: { name: 'err', x: 0, y: 176, w: MAIN_W, h: 100, items: ['Retry', 'Skip it'] },
      };
    case 'receipts': {
      const last = s.receipts.slice(-4).reverse();
      const body = last.length
        ? last.map((r) => `${r.outcome === 'done' ? 'OK  ' : r.outcome === 'skipped' ? 'SKIP' : 'NO  '} ${clip(r.title, 40)}`).join('\n')
        : 'Nothing yet.';
      return {
        texts: [header(s, 'receipts'), { name: 'body', x: 0, y: 50, w: MAIN_W, h: 200, content: body, capture: true }],
      };
    }
  }
}
