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
      return { ...base, header: s.label === 'OFFLINE' ? 'OFFLINE' : `${s.label} · OFFLINE`, title: 'BACKEND OFFLINE', lines: [clipWords(s.failure ?? '', 38), 'click to retry'], actions: ['RETRY'], dial: false };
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
        rows: v.slice(0, 4).map((i) => ({ title: i.title.toLowerCase().slice(0, 34), from: i.from.slice(0, 24), app: appIndex(i.app) })),
        moreBelow: Math.max(0, v.length - 4),
        position: v.length ? `${(cur.queue ?? 0) + 1}/${v.length}` : undefined,
      };
    }
    case 'detail':
      return item
        ? {
            ...base,
            header: `${s.label} · ${s.current + 1}/${visible(s).length}`,
            position: `${s.current + 1}/${visible(s).length}`,
            title: clipWords(item.title.toUpperCase(), 26),
            lines: [
              `from ${item.from.slice(0, 24)}`,
              ...(item.context ? [`they: ${clipWords(item.context, 38)}`] : []),
              `reply: ${clipWords(item.draft, 38)}`,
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
      return { ...base, header: `${s.label} · FAILED`, title: 'DID NOT RUN', lines: [(s.failure ?? '').slice(0, 46)], actions: ['RETRY', 'SKIP IT'] };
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
        receiptRows: s.receipts.slice(-3).map((r) => ({ outcome: r.outcome, title: clipWords(r.title.toLowerCase(), 24) })),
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

/** Renders one frame of the HUD. theta is the live ring rotation (animate toward thetaFor(selected)).
 *  slide is the queue cursor transition: pixels the spotlight item has left to settle. */
export function renderHud(sc: HudScene, theta = thetaFor(sc.selected), slide = 0): Buf {
  const b = new Buf();
  const f = F();
  // header
  b.text(sc.header, 16, 6, f.micro, 150, 1);
  b.line(16, 30, 140, 30, 1, 60);
  // title: big only on the brief screen; everywhere else it is quiet caps
  if (sc.screen === 'brief' || sc.screen === 'receipt') {
    b.text(sc.title, 16, 38, f.title, 255, 1);
  } else if (sc.title && sc.screen !== 'detail') {
    b.text(sc.title, 16, 42, f.body, 220, 3);
  }

  if (sc.screen === 'queue' && sc.rows?.length) {
    // spotlight: one item large, the previous and next ghosted above and below
    const cur = sc.rowCursor ?? 0;
    const row = sc.rows[cur] ?? sc.rows[0]!;
    const prev = sc.rows[cur - 1];
    const next = sc.rows[cur + 1];
    if (prev) b.text(prev.title, 24, 92, f.micro, 55, 1);
    b.text(row.title, 16, 130 + slide, f.body, 255);
    b.text(`from ${row.from}`, 16, 160 + slide, f.micro, 150, 1);
    if (next) b.text(next.title, 24, 198, f.micro, 55, 1);
    // tick rail: one small mark per visible row, the current one long and bright
    sc.rows.forEach((_, n) => {
      const on = n === cur;
      b.line(4, 96 + n * 12, 4 + (on ? 6 : 3), 96 + n * 12, 1, on ? 255 : 45);
    });
    if (sc.moreBelow) b.text(`+${sc.moreBelow} more`, 24, 220, f.micro, 90, 1);
  } else if (sc.screen === 'receipts' && sc.receiptRows?.length) {
    sc.receiptRows.forEach((row, n) => {
      const y = 84 + n * 32;
      if (row.outcome === 'done') {
        b.line(16, y + 6, 20, y + 11, 1, 220);
        b.line(20, y + 11, 28, y - 2, 1, 220);
      } else {
        b.line(16, y - 2, 26, y + 11, 1, 150);
        b.line(26, y - 2, 16, y + 11, 1, 150);
      }
      b.text(row.title, 38, y, f.body, row.outcome === 'done' ? 200 : 140);
    });
  } else if (sc.screen === 'detail') {
    // same hierarchy as the spotlight: caps title, dim from-line, the draft reply brightest
    b.text(sc.title, 16, 88, f.body, 230, 3);
    sc.lines.forEach((l, i) => {
      const y = 126 + i * 28;
      if (i === 0) b.text(l, 16, y, f.micro, 140, 1);
      else if (l.startsWith('!')) b.text(l, 16, y, f.body, 255);
      else b.text(l, 16, y, f.body, l.startsWith('reply') ? 230 : 150);
    });
  } else if (sc.screen === 'receipt') {
    b.text(sc.lines[0] ?? '', 16, 100, f.body, 210);
    if (sc.lines[1]) b.text(sc.lines[1], 16, 130, f.micro, 120, 1);
  } else {
    sc.lines.forEach((l, i) => b.text(l, 16, 88 + i * 26, f.body, i === 0 ? 210 : 140));
  }
  // action row: quiet labels; the highlighted one is brighter with a hairline underline
  if (sc.actions.length) {
    let x = 16;
    const y = sc.screen === 'queue' ? 246 : sc.screen === 'receipts' ? 224 : sc.screen === 'detail' ? 240 : 210;
    sc.actions.forEach((a, i) => {
      const on = i === sc.actionIndex && sc.screen !== 'queue';
      const w = b.text(a, x, y, f.micro, i === sc.actionIndex ? 235 : 130, 1);
      if (on) b.line(x, y + 20, x + w, y + 20, 1, 200);
      x += w + 26;
    });
  }
  // queue cells removed: the header already carries the count (sparse direction).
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

/** Cut at a word boundary so a long title never ends mid-word. */
function clipWords(t: string, max: number): string {
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const i = cut.lastIndexOf(' ');
  let out = i > 8 ? cut.slice(0, i) : cut;
  const open = out.lastIndexOf('(');
  if (open > 8 && out.indexOf(')', open) < 0) out = out.slice(0, open).trimEnd();
  return out;
}
