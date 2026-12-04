/**
 * The dial UI: the whole 576x288 display is composed as pixels and pushed as four
 * 288x144 bitmap tiles, so nothing here depends on the system font. hudScene() is the
 * pure, testable scene model; composeHud() renders it in the browser (canvas).
 *
 * The dial: a full circle centered on the far right edge (576,144); only its left half
 * shows. One arc segment per source, icon on the ring, count outside it, the selected
 * source's segment thicker with a corner-bracket reticle. Empty queue: no dial at all.
 */
import { openItem, RAIL_APPS, visible, VOICE_ACTION, type State } from './store';
import { ICON_PX } from './icondata';

export const APP_NAMES: Record<string, string> = { telegram: 'TELEGRAM', gmail: 'GMAIL', calendar: 'CALENDAR', drive: 'DRIVE' };

export interface QueueRow {
  title: string;
  from: string;
  app: number; // RAIL_APPS index, -1 unknown
}

export interface ReceiptRow {
  outcome: string;
  title: string;
}

export interface HudScene {
  screen: string;
  header: string;
  title: string;
  lines: string[];
  actions: string[];
  actionIndex: number;
  /** pending per source, whole queue, in RAIL_APPS order */
  perSource: number[];
  selected: number; // index into RAIL_APPS, -1 = none
  totalWaiting: number;
  dial: boolean;
  /** queue screen: highlighted row */
  rowCursor?: number;
  /** queue screen: up to three visible rows, plus how many more hide below */
  rows?: QueueRow[];
  moreBelow?: number;
  position?: string;
  /** receipts screen rows */
  receiptRows?: ReceiptRow[];
}

export interface HudCursor {
  /** Highlighted row on the queue screen. */
  queue?: number;
  /** Highlighted action on detail/error. */
  action?: number;
}

export function hudScene(s: State, cur: HudCursor = {}): HudScene {
  const perSource = RAIL_APPS.map((app) => s.pending.filter((i) => i.app === app).length);
  const totalWaiting = s.pending.length;
  const selected = s.filter ? RAIL_APPS.indexOf(s.filter as (typeof RAIL_APPS)[number]) : -1;
  const settled = s.receipts.length;
  const base = { screen: s.screen as string, perSource, selected, totalWaiting, dial: totalWaiting > 0, actionIndex: cur.action ?? 0 };
  const item = openItem(s);
  switch (s.screen) {
    case 'offline':
      return { ...base, header: `${s.label} · OFFLINE`, title: 'BACKEND OFFLINE', lines: [(s.failure ?? '').slice(0, 38), 'click to retry'], actions: ['RETRY'], dial: false };
    case 'brief':
      return totalWaiting === 0
        ? { ...base, header: `${s.label} · 0 WAITING`, title: 'QUEUE CLEAR', lines: [`${settled} settled · nothing waiting`, 'the dial appears when something needs you'], actions: ['REVIEW QUEUE', 'RECEIPTS', 'REFRESH'] }
        : { ...base, header: `${s.label} · ${totalWaiting} WAITING`, title: 'DANI', lines: [`${totalWaiting} actions need your OK`, s.pending[0] ? `next: ${s.pending[0].title.toLowerCase().slice(0, 30)}` : ''], actions: ['REVIEW QUEUE', 'RECEIPTS', 'REFRESH'] };
    case 'queue': {
      const v = visible(s);
      const appIndex = (a?: string) => (a ? RAIL_APPS.indexOf(a as (typeof RAIL_APPS)[number]) : -1);
      return {
        ...base,
        header: `${s.label} · ${s.filter ? `${APP_NAMES[s.filter]} ONLY` : 'ALL'}`,
        title: s.filter ? APP_NAMES[s.filter]! : 'QUEUE',
        lines: v.length ? [] : [`nothing waiting from ${s.filter ?? 'anywhere'}`, 'scroll or long-press to switch source'],
        actions: ['OPEN', 'NEXT', 'BACK'],
        rowCursor: cur.queue ?? 0,
        rows: v.slice(0, 3).map((i) => ({ title: i.title.toLowerCase().slice(0, 26), from: i.from.slice(0, 24), app: appIndex(i.app) })),
        moreBelow: Math.max(0, v.length - 3),
        position: v.length ? `${(cur.queue ?? 0) + 1}/${v.length}` : undefined,
      };
    }
    case 'detail':
      return item
        ? {
            ...base,
            header: `${s.label} · ${s.current + 1}/${visible(s).length}`,
            position: `${s.current + 1}/${visible(s).length}`,
            title: item.title.toUpperCase().slice(0, 20),
            lines: [
              `from ${item.from.slice(0, 24)}`,
              ...(item.context ? [`they: ${item.context.slice(0, 38)}`] : []),
              `reply: ${item.draft.slice(0, 38)}`,
              ...(s.failure ? [`! ${s.failure.slice(0, 36)}`] : []),
            ],
            actions: ['APPROVE', 'SKIP', 'REJECT', ...(s.voice ? [VOICE_ACTION.toUpperCase()] : [])],
          }
        : { ...base, header: s.label, title: 'NOTHING HERE', lines: [], actions: ['BACK'] };
    case 'listening':
      return { ...base, header: s.label, title: 'LISTENING', lines: ['speak now', 'click when done'], actions: [] };
    case 'transcribing':
      return { ...base, header: s.label, title: 'TRANSCRIBING', lines: ['one moment'], actions: [] };
    case 'running':
      return { ...base, header: s.label, title: 'RUNNING', lines: ['applying your OK'], actions: [] };
    case 'error':
      return { ...base, header: `${s.label} · FAILED`, title: 'DID NOT RUN', lines: [(s.failure ?? '').slice(0, 38)], actions: ['RETRY', 'SKIP IT'] };
    case 'receipt': {
      const r = s.last;
      const recorded = !!r && r.outcome === 'done' && r.ref.startsWith('recorded-');
      return {
        ...base,
        header: s.label,
        title: recorded ? 'RECORDED' : r && r.outcome !== 'done' ? r.outcome.toUpperCase() : 'DONE',
        lines: recorded ? [(r?.title ?? '').slice(0, 34), 'Nothing was sent'] : [(r?.title ?? '').slice(0, 34), r?.ref.slice(0, 34) ?? ''],
        actions: ['NEXT'],
      };
    }
    case 'receipts':
      return {
        ...base,
        header: `${s.label} · RECEIPTS`,
        title: 'RECEIPTS',
        lines: s.receipts.length ? [] : ['nothing yet'],
        actions: ['BACK'],
        receiptRows: s.receipts.slice(-3).map((r) => ({ outcome: r.outcome, title: r.title.toLowerCase().slice(0, 24) })),
      };
    default:
      return { ...base, header: s.label, title: 'DANI', lines: [], actions: [] };
  }
}

// ---- pixel rendering ----
// Everything below draws into one 576x288 intensity buffer (0-255). Grays become the
// display's green shades, so dithering and antialiased type read as glow and softness.
// Pure TS: the same code renders the app, the stills probe, and the node tests.

import { FONTS, type Face } from './fontdata';

export const W = 576;
export const H = 288;

export class Buf {
  data = new Uint8Array(W * H);
  px(x: number, y: number, v: number) {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y | 0) * W + (x | 0);
    if (v > this.data[i]!) this.data[i] = v > 255 ? 255 : v;
  }
  clearDisc(cx: number, cy: number, r: number) {
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const x = (cx + dx) | 0;
        const y = (cy + dy) | 0;
        if (x >= 0 && y >= 0 && x < W && y < H) this.data[y * W + x] = 0;
      }
  }
  disc(cx: number, cy: number, r: number, v: number) {
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r) this.px(cx + dx, cy + dy, v);
  }
  line(x0: number, y0: number, x1: number, y1: number, w = 1, v = 255) {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(len * 2));
    const r = Math.max(0, Math.floor(w / 2));
    for (let i = 0; i <= steps; i++) this.disc(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, r, v);
  }
  /** Stroked arc; angles in degrees, clockwise from +x (y down). */
  arc(cx: number, cy: number, r: number, a0: number, a1: number, w = 1, v = 255) {
    const steps = Math.max(2, Math.ceil((((a1 - a0) * Math.PI) / 180) * r * 2));
    const br = Math.max(0, Math.floor(w / 2));
    for (let i = 0; i <= steps; i++) {
      const t = ((a0 + ((a1 - a0) * i) / steps) * Math.PI) / 180;
      this.disc(cx + r * Math.cos(t), cy + r * Math.sin(t), br, v);
    }
  }
  text(str: string, x: number, y: number, face: Face, v = 255, tracking = 0) {
    let pen = x;
    for (const ch of str) {
      const g = face.glyphs[ch] ?? face.glyphs[' '];
      if (!g) continue;
      for (let gy = 0; gy < g.h; gy++) {
        const row = g.rows[gy]!;
        for (let gx = 0; gx < g.w; gx++) {
          const g4 = parseInt(row[gx]!, 16);
          if (g4) this.px(pen + g.ox + gx, y + g.oy + gy, Math.round((v * (g4 + 1)) / 16));
        }
      }
      pen += g.adv + tracking;
    }
    return pen - x;
  }
  textWidth(str: string, face: Face, tracking = 0) {
    let wdt = 0;
    for (const ch of str) wdt += (face.glyphs[ch]?.adv ?? 4) + tracking;
    return wdt;
  }
}

/** Bayer 4x4 threshold map, used to stipple low intensities into a glow. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Dithered halo band around radius r between angles a0..a1. */
function glowArc(b: Buf, cx: number, cy: number, r: number, a0: number, a1: number, maxV: number) {
  for (const dr of [-14, -11, 11, 14]) {
    const rr = r + dr;
    const steps = Math.ceil((((a1 - a0) * Math.PI) / 180) * rr);
    for (let i = 0; i <= steps; i++) {
      const t = ((a0 + ((a1 - a0) * i) / steps) * Math.PI) / 180;
      const x = Math.round(cx + rr * Math.cos(t));
      const y = Math.round(cy + rr * Math.sin(t));
      const fall = maxV * (1 - Math.abs(dr) / 16);
      if (fall > (BAYER[((y & 3) << 2) | (x & 3)]! + 0.5) * 16) b.px(x, y, fall);
    }
  }
}

const DIAL = { cx: 576, cy: 144, r: 130 };
/** Segment angular bounds, top to bottom, RAIL_APPS order. */
const SEGS: [number, number][] = [[228, 268], [183, 223], [138, 178], [93, 133]];
/** Where the selected source sits: the middle of the visible half-ring. */
export const FRONT = 180;

/** Ring rotation (degrees added to every segment) that puts source i at FRONT. */
export function thetaFor(i: number): number {
  if (i < 0) return 0;
  const [a0, a1] = SEGS[i]!;
  return FRONT - (a0 + a1) / 2;
}

function drawIcon(b: Buf, app: number, x: number, y: number, v = 255) {
  const rows = ICON_PX[app]!;
  for (let dy = 0; dy < rows.length; dy++)
    for (let dx = 0; dx < rows[dy]!.length; dx++) if (rows[dy]![dx] !== '.') b.px(x + dx, y + dy, v);
}

function bracket(b: Buf, x0: number, y0: number, x1: number, y1: number, a = 10, v = 255, w = 2) {
  for (const [cx, cy, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]] as const) {
    b.line(cx, cy, cx + sx * a, cy, w, v);
    b.line(cx, cy, cx, cy + sy * a, w, v);
  }
}

const F = () => ({ title: FONTS.title!, body: FONTS.body!, micro: FONTS.micro!, num: FONTS.num! });

/** Renders one frame of the HUD. theta is the live ring rotation (animate toward thetaFor(selected)). */
export function renderHud(sc: HudScene, theta = thetaFor(sc.selected)): Buf {
  const b = new Buf();
  const f = F();
  // header + position
  b.text(sc.header, 16, 6, f.micro, 150, 1);
  b.line(16, 30, 200, 30, 1, 70);
  if (sc.position) b.text(sc.position, 360, 6, f.micro, 150, 1);
  // title
  b.text(sc.title, 16, 38, f.title, 255, 1);

  const L = 8; // left edge of selectable rows
  const R = 404; // right edge of the content region (the dial owns the rest)
  if (sc.screen === 'queue' && sc.rows?.length) {
    // one card row per item: big index numeral, title, from, source pip; the cursor brackets the row
    sc.rows.forEach((row, n) => {
      const y = 76 + n * 56;
      const isCur = n === (sc.rowCursor ?? 0);
      b.text(String(n + 1), 16, y + 2, f.title, isCur ? 255 : 110);
      b.text(row.title, 66, y, f.body, isCur ? 255 : 190);
      b.text(row.from, 66, y + 24, f.micro, 130, 1);
      if (row.app >= 0) drawIcon(b, row.app, R - 34, y + 4, isCur ? 255 : 140);
      if (isCur) bracket(b, L, y - 10, R, y + 44, 10, 255, 2);
    });
    if (sc.moreBelow) {
      // scroll hint, tucked under the position readout
      const w = b.text(`${sc.moreBelow} MORE`, 316, 26, f.micro, 150, 2);
      b.line(316 + w + 8, 32, 316 + w + 13, 38, 1, 150);
      b.line(316 + w + 13, 38, 316 + w + 18, 32, 1, 150);
    }
  } else if (sc.screen === 'receipts' && sc.receiptRows?.length) {
    sc.receiptRows.forEach((row, n) => {
      const y = 80 + n * 48;
      if (row.outcome === 'done') {
        b.line(16, y + 8, 22, y + 14, 2, 255);
        b.line(22, y + 14, 34, y - 2, 2, 255);
      } else {
        b.line(16, y - 2, 32, y + 14, 2, 180);
        b.line(32, y - 2, 16, y + 14, 2, 180);
      }
      b.text(row.title, 48, y, f.body, row.outcome === 'done' ? 220 : 150);
      b.text(row.outcome, 48, y + 24, f.micro, 130, 2);
    });
  } else {
    sc.lines.forEach((l, i) => b.text(l, 16, 84 + i * 24, f.body, i === 0 ? 220 : 150));
  }
  if (sc.screen === 'error') {
    // warning mark beside the title
    b.line(360, 66, 384, 24, 2, 255);
    b.line(384, 24, 408, 66, 2, 255);
    b.line(408, 66, 360, 66, 2, 255);
    b.text('!', 380, 34, f.title, 255);
  }
  // action row: the highlighted action carries a corner bracket
  if (sc.actions.length) {
    let x = 16;
    const y = sc.screen === 'queue' || sc.screen === 'receipts' ? 240 : 210;
    sc.actions.forEach((a, i) => {
      const on = i === sc.actionIndex && sc.screen !== 'queue';
      const w = b.textWidth(a, f.micro, 1);
      if (on) bracket(b, x - 8, y - 8, x + w + 8, y + 18, 7, 255, 2);
      x += b.text(a, x, y, f.micro, i === sc.actionIndex ? 255 : 150, 1) + 30;
    });
  }
  // queue cells: one box per waiting action (the header already carries the count).
  // Skipped on queue/receipts: the rows there are the queue.
  for (let i = 0; i < (sc.screen === 'queue' || sc.screen === 'receipts' ? 0 : sc.totalWaiting); i++) {
    const x = 16 + i * 24;
    for (const [px, py, pw, ph] of [[x, 250, 18, 1], [x, 265, 18, 1], [x, 250, 1, 16], [x + 17, 250, 1, 16]] as const)
      b.line(px, py, px + pw - 1, py + ph - 1, 1, 140);
  }
  if (!sc.dial) return b;
  const { cx, cy, r } = DIAL;
  // tick scale on the fixed frame, inner edge, the part the ring slides under
  for (let a = 96; a <= 264; a += 6) {
    const long = a % 30 === 0;
    const t = (a * Math.PI) / 180;
    const r1 = r - 20;
    const r2 = r - (long ? 32 : 26);
    b.line(cx + r1 * Math.cos(t), cy + r1 * Math.sin(t), cx + r2 * Math.cos(t), cy + r2 * Math.sin(t), 1, long ? 120 : 60);
  }
  // the rotating ring
  SEGS.forEach(([a0, a1], i) => {
    const sel = i === sc.selected;
    b.arc(cx, cy, r, a0 + theta, a1 + theta, sel ? 5 : 2, sel ? 255 : 170);
    if (sel) glowArc(b, cx, cy, r, a0 + theta, a1 + theta, 90);
    // Sources the ring has carried off the visible half are gone, like a real dial: no icon, no count.
    const mid = (a0 + a1) / 2 + theta;
    const wrapped = ((mid % 360) + 360) % 360;
    if (wrapped < 92 || wrapped > 268) return;
    const am = (mid * Math.PI) / 180;
    const ix = Math.round(cx + r * Math.cos(am) - 14);
    const iy = Math.round(cy + r * Math.sin(am) - 14);
    b.clearDisc(ix + 14, iy + 14, 19);
    drawIcon(b, i, ix, iy, sc.perSource[i] === 0 ? 110 : 255);
    // count rides outside the ring next to its icon
    let lx = Math.round(cx + (r + 30) * Math.cos(am));
    let ly = Math.round(cy + (r + 30) * Math.sin(am));
    lx = Math.min(Math.max(lx, 14), 556);
    ly = Math.min(Math.max(ly, 20), 268);
    b.text(String(sc.perSource[i]), lx - 5, ly - 10, f.body, sc.perSource[i] === 0 ? 110 : 255);
  });
  // the front bracket: fixed at the middle of the visible half, the ring rotates into it
  if (sc.selected >= 0) {
    const t = (FRONT * Math.PI) / 180;
    const fx = cx + r * Math.cos(t);
    const fy = cy + r * Math.sin(t);
    bracket(b, Math.round(fx - 22), Math.round(fy - 22), Math.round(fx + 22), Math.round(fy + 22), 11, 255, 2);
  }
  return b;
}

/** Browser only: encodes the buffer as the four 288x144 base64 RGBA PNG tiles the host takes. */
export function encodeTiles(b: Buf): string[] {
  const tiles: string[] = [];
  for (const [ox, oy] of [[0, 0], [288, 0], [0, 144], [288, 144]] as const) {
    const t = document.createElement('canvas');
    t.width = 288;
    t.height = 144;
    const ctx = t.getContext('2d')!;
    const img = ctx.createImageData(288, 144);
    for (let y = 0; y < 144; y++)
      for (let x = 0; x < 288; x++) {
        const v = b.data[(oy + y) * W + (ox + x)]!;
        const o = (y * 288 + x) * 4;
        if (v === 0) {
          img.data[o + 3] = 0; // clear pixels must be (0,0,0,0): the host keys on RGB
        } else {
          img.data[o] = v;
          img.data[o + 1] = v;
          img.data[o + 2] = v;
          img.data[o + 3] = 255;
        }
      }
    ctx.putImageData(img, 0, 0);
    tiles.push(t.toDataURL('image/png').split(',')[1]!);
  }
  return tiles;
}
