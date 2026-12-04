import { describe, expect, it } from 'vitest';
import type { ActionItem } from '../src/model';
import { initialState, nextFilter, openItem, prevFilter, reduce, visible } from '../src/store';
import { FRONT, hudScene, renderHud, thetaFor } from '../src/hud';
import { toGesture } from '../src/glasses';
import { OsEventTypeList } from '@evenrealities/even_hub_sdk';

const items: ActionItem[] = [
  { id: 't1', app: 'telegram', title: 'TG one', from: 'A', draft: 'd' },
  { id: 't2', app: 'telegram', title: 'TG two', from: 'B', draft: 'd' },
  { id: 'g1', app: 'gmail', title: 'Mail one', from: 'C', draft: 'd' },
  { id: 'c1', app: 'calendar', title: 'Cal one', from: 'D', draft: 'd' },
];

describe('dial filter', () => {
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

  it('scroll up walks the dial backwards through the same sources', () => {
    let s = initialState('TEST', items);
    expect(prevFilter(s)).toBe('calendar'); // from ALL, up lands on the last live source
    s = reduce(s, { type: 'click', index: 0 });
    s = reduce(s, { type: 'cycle' }); // telegram
    s = reduce(s, { type: 'cycle' }); // gmail
    s = reduce(s, { type: 'cycle', dir: 'prev' });
    expect(s.filter).toBe('telegram');
    s = reduce(s, { type: 'cycle', dir: 'prev' });
    expect(s.filter).toBeUndefined(); // before the first source: ALL
  });

  it('filters the queue and indexes the open item within the filter', () => {
    let s = initialState('TEST', items);
    s = reduce(s, { type: 'click', index: 0 });
    s = reduce(s, { type: 'cycle' }); // telegram
    expect(visible(s).map((i) => i.id)).toEqual(['t1', 't2']);
    s = reduce(s, { type: 'click', index: 1 });
    expect(openItem(s)?.id).toBe('t2');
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

describe('dial HUD', () => {
  it('shows one count per source over the whole queue, and selects only under a filter', () => {
    let s = initialState('TEST', items);
    s = reduce(s, { type: 'click', index: 0 });
    let sc = hudScene(s);
    expect(sc.perSource).toEqual([2, 1, 1, 0]);
    expect(sc.selected).toBe(-1);
    expect(sc.dial).toBe(true);
    s = reduce(s, { type: 'cycle' });
    sc = hudScene(s);
    expect(sc.selected).toBe(0);
    expect(sc.header).toContain('TELEGRAM ONLY');
  });

  it('rotates the selected source to the front of the semicircle', () => {
    for (let i = 0; i < 4; i++) {
      expect(thetaFor(i)).toBeCloseTo(FRONT - [248, 203, 158, 113][i]!);
    }
  });

  it('drops the dial entirely when nothing is pending', () => {
    const sc = hudScene(initialState('TEST', []));
    expect(sc.dial).toBe(false);
    const buf = renderHud(sc);
    expect(buf.data.some((v) => v > 0)).toBe(true); // the screen itself still renders
  });

  it('renders pixels for every screen', () => {
    let s = initialState('TEST', items);
    const screens = [s, reduce(s, { type: 'click', index: 0 }), reduce(reduce(s, { type: 'click', index: 0 }), { type: 'click', index: 0 })];
    for (const st of screens) {
      const buf = renderHud(hudScene(st));
      expect(buf.data.some((v) => v > 0)).toBe(true);
    }
  });
});

describe('event mapping', () => {
  it('maps click, double click, long press and scroll to gestures', () => {
    expect(toGesture({ sysEvent: { eventType: OsEventTypeList.CLICK_EVENT } } as never)).toBe('click');
    expect(toGesture({ sysEvent: {} } as never)).toBe('click'); // protobuf default
    expect(toGesture({ sysEvent: { eventType: OsEventTypeList.DOUBLE_CLICK_EVENT } } as never)).toBe('double');
    expect(toGesture({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_EVENT } } as never)).toBe('long');
    expect(toGesture({ sysEvent: { eventType: OsEventTypeList.SCROLL_TOP_EVENT } } as never)).toBe('up');
    expect(toGesture({ sysEvent: { eventType: OsEventTypeList.SCROLL_BOTTOM_EVENT } } as never)).toBe('down');
  });
  it('ignores foreground events', () => {
    expect(toGesture({ sysEvent: { eventType: OsEventTypeList.FOREGROUND_ENTER_EVENT } } as never)).toBeUndefined();
  });
});
