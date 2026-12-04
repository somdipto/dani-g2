import { describe, expect, it } from 'vitest';
import type { ActionItem } from '../src/model';
import { initialState, nextFilter, openItem, reduce, visible } from '../src/store';
import { MAIN_W, RAIL_W, render, W } from '../src/view';
import { toInput } from '../src/glasses';
import { OsEventTypeList } from '@evenrealities/even_hub_sdk';

const items: ActionItem[] = [
  { id: 't1', app: 'telegram', title: 'TG one', from: 'A', draft: 'd' },
  { id: 't2', app: 'telegram', title: 'TG two', from: 'B', draft: 'd' },
  { id: 'g1', app: 'gmail', title: 'Mail one', from: 'C', draft: 'd' },
  { id: 'c1', app: 'calendar', title: 'Cal one', from: 'D', draft: 'd' },
];

describe('notch filter', () => {
  it('cycles ALL, then only apps that have pending items, then back to ALL', () => {
    let s = initialState('TEST', items);
    expect(nextFilter(s)).toBe('telegram');
    s = reduce(s, { type: 'click', index: 0 }); // -> queue
    s = reduce(s, { type: 'cycle' });
    expect(s.filter).toBe('telegram');
    s = reduce(s, { type: 'cycle' });
    expect(s.filter).toBe('gmail');
    s = reduce(s, { type: 'cycle' });
    expect(s.filter).toBe('calendar');
    s = reduce(s, { type: 'cycle' });
    expect(s.filter).toBeUndefined(); // drive has no items: skipped, wraps to ALL
  });

  it('filters the queue and indexes the open item within the filter', () => {
    let s = initialState('TEST', items);
    s = reduce(s, { type: 'click', index: 0 });
    s = reduce(s, { type: 'cycle' }); // telegram
    expect(visible(s).map((i) => i.id)).toEqual(['t1', 't2']);
    s = reduce(s, { type: 'click', index: 1 });
    expect(openItem(s)?.id).toBe('t2');
  });

  it('settling under a filter removes the right item and keeps the filter', () => {
    let s = initialState('TEST', items);
    s = reduce(s, { type: 'click', index: 0 });
    s = reduce(s, { type: 'cycle' });
    s = reduce(s, { type: 'click', index: 0 });
    s = reduce(s, { type: 'click', index: 1 }); // skip t1
    expect(s.pending.map((i) => i.id)).toEqual(['t2', 'g1', 'c1']);
    expect(s.filter).toBe('telegram');
  });

  it('a drained source still cycles forward in rail order, not back to ALL', () => {
    let s = initialState('TEST', items);
    s = reduce(s, { type: 'click', index: 0 });
    s = reduce(s, { type: 'cycle' }); // telegram
    s = reduce(s, { type: 'click', index: 0 });
    s = reduce(s, { type: 'click', index: 1 }); // skip t1
    s = reduce(s, { type: 'click', index: 0 }); // back to queue
    s = reduce(s, { type: 'click', index: 0 }); // open t2
    s = reduce(s, { type: 'click', index: 1 }); // skip t2: telegram drained, filter kept
    s = reduce(s, { type: 'click', index: 0 }); // back to queue
    s = reduce(s, { type: 'cycle' });
    expect(s.filter).toBe('gmail');
  });

  it('cycling resets the cursor to the first filtered item', () => {
    let s = initialState('TEST', items);
    s = reduce(s, { type: 'click', index: 0 });
    s = reduce(s, { type: 'click', index: 1 }); // open t2
    s = reduce(s, { type: 'back' });
    s = reduce(s, { type: 'cycle' });
    expect(s.current).toBe(0);
  });
});

describe('notch rail view', () => {
  it('draws one icon card per source inside the display, with pixel-drawn counts over the whole queue', () => {
    let s = initialState('TEST', items);
    s = reduce(s, { type: 'click', index: 0 });
    s = reduce(s, { type: 'cycle' }); // telegram selected
    const p = render(s);
    const tiles = p.images ?? [];
    expect(tiles.map((t) => t.name)).toEqual(['rail-telegram', 'rail-gmail', 'rail-calendar', 'rail-drive']);
    for (const tile of tiles) {
      expect(tile.x).toBeGreaterThanOrEqual(W - RAIL_W);
      expect(tile.x + tile.w).toBeLessThanOrEqual(W);
      expect(tile.y + tile.h).toBeLessThanOrEqual(288);
      expect(tile.data.length).toBeGreaterThan(100); // a real PNG, not a placeholder
    }
    // every card carries its own count digit, so a different count is a different tile
    expect(tiles[0]!.data).not.toBe(tiles[3]!.data); // telegram 2 vs drive 0
    // the selected source's card differs from an unselected one with the same pending state
    expect(tiles[0]!.data).not.toBe(tiles[1]!.data);
    // an empty source is dithered gray: its card differs from a live unselected one
    expect(tiles[3]!.data).not.toBe(tiles[1]!.data);
    // no separate count text cells: the digit is drawn inside the tile
    expect(p.texts.filter((t) => t.name.startsWith('rail-'))).toHaveLength(0);
  });

  it('re-renders a card when its count changes', () => {
    let s = initialState('TEST', items);
    const before = render(s).images!.find((t) => t.name === 'rail-telegram')!.data;
    s = { ...s, pending: s.pending.filter((i) => i.id !== 't1') };
    const after = render(s).images!.find((t) => t.name === 'rail-telegram')!.data;
    expect(after).not.toBe(before);
  });

  it('drops the rail entirely when nothing is pending', () => {
    const s = initialState('TEST', []);
    const p = render(s);
    expect(p.images ?? []).toHaveLength(0);
    expect(p.texts.filter((t) => t.name.startsWith('rail-'))).toHaveLength(0);
  });

  it('keeps all content left of the rail', () => {
    let s = initialState('TEST', items);
    const screens = [s, reduce(s, { type: 'click', index: 0 })];
    for (const st of screens) {
      const p = render(st);
      const main = [...p.texts.filter((t) => !t.name.startsWith('rail-')), ...(p.list ? [p.list] : [])];
      for (const b of main) expect(b.x + b.w).toBeLessThanOrEqual(MAIN_W);
    }
  });

  it('shows only the filtered source in the queue list', () => {
    let s = initialState('TEST', items);
    s = reduce(s, { type: 'click', index: 0 });
    s = reduce(s, { type: 'cycle' });
    const p = render(s);
    expect(p.list!.items).toHaveLength(2);
    expect(p.list!.items.every((i) => i.startsWith('TG '))).toBe(true);
    expect(p.texts[0]!.content).toContain('TG only');
  });

  it('says so when the selected source has nothing waiting', () => {
    const one: ActionItem[] = [{ id: 'g', app: 'gmail', title: 'x', from: 'y', draft: 'd' }];
    let s = initialState('TEST', one);
    s = { ...s, filter: 'telegram' };
    const p = render({ ...s, screen: 'queue' });
    expect(p.list!.items[0]).toContain('Nothing waiting');
  });
});

describe('glasses input', () => {
  it('maps long-press start to a notch cycle, and ignores the release', () => {
    const press = toInput({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_EVENT } } as never);
    expect(press).toEqual({ type: 'cycle' });
    const rel = toInput({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_RELEASE_EVENT } } as never);
    expect(rel).toBeUndefined();
  });
});
