import { describe, expect, it } from 'vitest';
import { Controller } from '../src/controller';
import type { ActionItem, Executor, QueueSource } from '../src/model';
import { SimulatedExecutor } from '../src/adapters';
import { finishRun, initialState, reduce } from '../src/store';
import { render } from '../src/view';
import { hudScene } from '../src/hud';

import { OsEventTypeList } from '@evenrealities/even_hub_sdk';

const items: ActionItem[] = [
  { id: 'a', app: 'gmail', title: 'Reply: invoice', from: 'Test', draft: 'Draft A' },
  { id: 'b', app: 'drive', title: 'Share deck', from: 'Test', draft: 'Draft B' },
];
const NOW = new Date('2026-11-23T10:00:00Z');

describe('reducer', () => {
  it('walks brief -> queue -> detail -> running', () => {
    let s = initialState('TEST', items);
    s = reduce(s, { type: 'click', index: 0 });
    expect(s.screen).toBe('queue');
    s = reduce(s, { type: 'click', index: 1 });
    expect(s.screen).toBe('detail');
    expect(s.current).toBe(1);
    s = reduce(s, { type: 'click', index: 0 });
    expect(s.screen).toBe('running');
  });

  it('never approves without an explicit approve choice', () => {
    let s = initialState('TEST', items);
    s = reduce(reduce(s, { type: 'click', index: 0 }), { type: 'click', index: 0 });
    expect(s.screen).toBe('detail');
    s = reduce(s, { type: 'back' });
    expect(s.screen).toBe('queue');
    expect(s.receipts).toHaveLength(0);
  });

  it('skip and reject leave a receipt and remove the item', () => {
    let s = initialState('TEST', items);
    s = reduce(reduce(s, { type: 'click', index: 0 }), { type: 'click', index: 0 });
    s = reduce(s, { type: 'click', index: 1 }, NOW);
    expect(s.screen).toBe('receipt');
    expect(s.receipts[0]).toMatchObject({ itemId: 'a', outcome: 'skipped' });
    expect(s.pending.map((p) => p.id)).toEqual(['b']);
    s = reduce(s, { type: 'click', index: 0 });
    s = reduce(s, { type: 'click', index: 0 });
    s = reduce(s, { type: 'menu', id: 3 }, NOW);
    expect(s.receipts[1]).toMatchObject({ itemId: 'b', outcome: 'rejected' });
    expect(s.screen).toBe('receipt');
    expect(reduce(s, { type: 'click', index: 0 }).screen).toBe('brief');
  });

  it('failure offers retry, then success records done', () => {
    let s = initialState('TEST', items);
    s = reduce(reduce(s, { type: 'click', index: 0 }), { type: 'click', index: 0 });
    s = reduce(s, { type: 'click', index: 0 });
    s = finishRun(s, { ok: false, reason: 'boom' });
    expect(s.screen).toBe('error');
    expect(s.pending).toHaveLength(2);
    s = reduce(s, { type: 'click', index: 0 });
    expect(s.screen).toBe('running');
    s = finishRun(s, { ok: true, ref: 'r1' }, NOW);
    expect(s.receipts[0]).toMatchObject({ outcome: 'done', ref: 'r1' });
  });

  it('ignores input while an approval is running', () => {
    let s = initialState('TEST', items);
    s = reduce(reduce(s, { type: 'click', index: 0 }), { type: 'click', index: 0 });
    s = reduce(s, { type: 'click', index: 0 });
    expect(reduce(s, { type: 'click', index: 1 })).toBe(s);
  });

  it('drops items that already have a saved receipt', () => {
    const s = initialState('TEST', items, [
      { itemId: 'a', title: 'x', outcome: 'done', ref: 'r', at: NOW.toISOString() },
    ]);
    expect(s.pending.map((p) => p.id)).toEqual(['b']);
  });
});

describe('view', () => {
  it('stays inside the 576x288 display and the container limits', () => {
    let s = initialState('SAMPLE DATA', items);
    const screens = [s];
    s = reduce(s, { type: 'click', index: 0 });
    screens.push(s);
    s = reduce(s, { type: 'click', index: 0 });
    screens.push(s, { ...s, screen: 'running' }, { ...s, screen: 'error', failure: 'x'.repeat(300) }, { ...s, screen: 'receipts' });
    for (const st of screens) {
      const p = render(st, {}, ['AAAA', 'BBBB', 'CCCC', 'DDDD']);
      // one invisible full-screen capture text plus the four display tiles, all inside 576x288
      expect(p.texts).toHaveLength(1);
      expect(p.texts[0]!.capture).toBe(true);
      const boxes = [...p.texts, ...(p.images ?? [])];
      for (const b of boxes) {
        expect(b.x + b.w).toBeLessThanOrEqual(576);
        expect(b.y + b.h).toBeLessThanOrEqual(288);
      }
    }
  });

  it('shows the data label so sample data is never mistaken for real data', () => {
    expect(hudScene(initialState('SAMPLE DATA', items)).header).toContain('SAMPLE DATA');
  });

});

describe('controller', () => {
  const source: QueueSource = { load: async () => ({ label: 'TEST', items }) };
  const mem = () => {
    const m = new Map<string, string>();
    return { get: async (k: string) => m.get(k) ?? '', set: async (k: string, v: string) => void m.set(k, v), m };
  };

  it('runs the executor only after approve and persists the receipt', async () => {
    const calls: string[] = [];
    const resolved: string[] = [];
    const exec: Executor = {
      approve: async (i) => (calls.push(i.id), { ok: true, ref: 'ok-' + i.id }),
      resolve: async (i, o) => void resolved.push(`${i.id}:${o}`),
    };
    const store = mem();
    const c = new Controller(source, exec, store, () => {});
    await c.start();
    await c.handle({ type: 'click', index: 0 });
    await c.handle({ type: 'click', index: 0 });
    expect(calls).toEqual([]);
    await c.handle({ type: 'click', index: 0 });
    expect(calls).toEqual(['a']);
    expect(c.state.screen).toBe('receipt');
    expect(JSON.parse(store.m.get('dani-g2.receipts.v1')!)).toHaveLength(1);
    const c2 = new Controller(source, exec, store, () => {});
    await c2.start();
    expect(c2.state.pending.map((p) => p.id)).toEqual(['b']);
  });

  it('simulated executor fails once for the flagged item, then succeeds', async () => {
    const ex = new SimulatedExecutor(1, ['b']);
    expect((await ex.approve(items[1]!)).ok).toBe(false);
    expect((await ex.approve(items[1]!)).ok).toBe(true);
    expect((await ex.approve(items[0]!)).ok).toBe(true);
  });
});

import { parseItems } from '../src/validate';

describe('validation and robustness', () => {
  it('drops malformed and duplicate items instead of guessing', () => {
    const { items, dropped } = parseItems({
      items: [{ id: 'a', title: 't', draft: 'd' }, { id: 'a', title: 't', draft: 'd' }, { title: 'no id', draft: 'd' }, 5, null],
    });
    expect(items).toHaveLength(1);
    expect(dropped).toBe(4);
  });
  it('rejects a payload without an items array', () => {
    expect(() => parseItems({})).toThrow();
  });
  it('caps the queue at 20 items (glasses list limit)', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ id: String(i), title: 't', draft: 'd' }));
    expect(parseItems({ items: many }).items).toHaveLength(20);
  });
  it('no backend and no demo: offline screen, not sample data', async () => {
    const c = new Controller(undefined, new SimulatedExecutor(1), { get: async () => '', set: async () => {} }, () => {});
    await c.start();
    expect(c.state.screen).toBe('offline');
    expect(hudScene(c.state).lines.join('\n')).toContain('No backend set');
  });
  it('a failing source shows offline and Try again recovers', async () => {
    let fail = true;
    const src: QueueSource = { load: async () => { if (fail) throw new Error('down'); return { label: 'LIVE', items }; } };
    const c = new Controller(src, new SimulatedExecutor(1), { get: async () => '', set: async () => {} }, () => {});
    await c.start();
    expect(c.state.screen).toBe('offline');
    fail = false;
    await c.handle({ type: 'click', index: 0 });
    expect(c.state.screen).toBe('brief');
    expect(c.state.pending).toHaveLength(2);
  });
  it('Refresh picks up new items and keeps receipts', async () => {
    let list = [items[0]!];
    const src: QueueSource = { load: async () => ({ label: 'LIVE', items: list }) };
    const c = new Controller(src, new SimulatedExecutor(1), { get: async () => '', set: async () => {} }, () => {});
    await c.start();
    await c.handle({ type: 'click', index: 0 });
    await c.handle({ type: 'click', index: 0 });
    await c.handle({ type: 'click', index: 1 }); // skip a
    list = [items[0]!, items[1]!];
    await c.handle({ type: 'click', index: 0 }); // receipt -> brief
    await c.handle({ type: 'click', index: 2 }); // refresh
    expect(c.state.pending.map((p) => p.id)).toEqual(['b']);
    expect(c.state.receipts).toHaveLength(1);
  });
  it('skip is reported to the executor so the backend stays in sync', async () => {
    const seen: string[] = [];
    const exec: Executor = { approve: async () => ({ ok: true, ref: 'r' }), resolve: async (i, o) => void seen.push(`${i.id}:${o}`) };
    const c = new Controller({ load: async () => ({ label: 'LIVE', items }) }, exec, { get: async () => '', set: async () => {} }, () => {});
    await c.start();
    await c.handle({ type: 'click', index: 0 });
    await c.handle({ type: 'click', index: 0 });
    await c.handle({ type: 'click', index: 2 });
    expect(seen).toEqual(['a:rejected']);
  });
});

describe('honest receipts', () => {
  it('a record-only approval is shown as Recorded, not Done', () => {
    let s = initialState('LIVE', items);
    s = reduce(reduce(s, { type: 'click', index: 0 }), { type: 'click', index: 0 });
    s = reduce(s, { type: 'click', index: 0 });
    s = finishRun(s, { ok: true, ref: 'recorded-ab12' });
    const sc = hudScene(s);
    expect(sc.title).toBe('RECORDED');
    expect(sc.lines.join('\n')).toContain('Nothing was sent');
  });
});
