import { formatEvenHubPageContainerValidationError, validateEvenHubPageContainer } from '@evenrealities/even_hub_sdk';
import { describe, expect, it } from 'vitest';
import { containersFor } from '../src/glasses';
import type { ActionItem } from '../src/model';
import { initialState, offlineState, reduce, type State } from '../src/store';
import { render } from '../src/view';
import { hudScene } from '../src/hud';

const long = 'word '.repeat(80);
const items: ActionItem[] = [
  { id: 'a', title: `Reply: ${long}`, from: `Someone ${long}`, context: long, draft: long, app: 'telegram' },
  { id: 'b', title: 'Digest: News (7 new)', from: 'News', context: '- one\n- two\n- three\n- four\n- five\n+2 more', draft: 'Mark as read. Nothing is sent.', app: 'telegram' },
  { id: 'c', title: 'Plain', from: 'F', draft: 'D', app: 'gmail' },
];

function screens(): [string, State][] {
  const brief = initialState('LIVE', items, [], true);
  const queue = reduce(brief, { type: 'click', index: 0 });
  const detail = reduce(queue, { type: 'click', index: 0 });
  return [
    ['offline', offlineState('OFFLINE', long)],
    ['brief', brief],
    ['queue', queue],
    ['detail', detail],
    ['detail with failure', { ...detail, failure: long }],
    ['detail without voice', { ...detail, voice: false }],
    ['listening', reduce(detail, { type: 'click', index: 3 })],
    ['transcribing', { ...detail, screen: 'transcribing' }],
    ['running', reduce(detail, { type: 'click', index: 0 })],
    ['error', { ...detail, screen: 'error', failure: long }],
    ['receipts', { ...brief, screen: 'receipts' }],
  ];
}

describe('every screen is accepted by the Even Hub SDK validator', () => {
  for (const [name, state] of screens()) {
    it(name, () => {
      const result = validateEvenHubPageContainer(containersFor(render(state, {}, ['AAAA', 'BBBB', 'CCCC', 'DDDD'])) as never);
      expect(result.valid, result.valid ? '' : formatEvenHubPageContainerValidationError(result)).toBe(true);
    });
  }

  it('stays within the platform container budget: 12 total, 8 texts, 4 images', () => {
    for (const [, state] of screens()) {
      const p = render(state);
      const texts = p.texts.length;
      const lists = p.list ? 1 : 0;
      const images = (p.images ?? []).length;
      expect(texts + lists + images).toBeLessThanOrEqual(12);
      expect(texts).toBeLessThanOrEqual(8);
      expect(images).toBeLessThanOrEqual(4);
    }
  });

  it('the queue shows at most three rows and the action row carries the voice entry only when voice is on', () => {
    const many = Array.from({ length: 6 }, (_, i) => ({ id: `i${i}`, title: `T${i}`, from: 'F', draft: 'D' }));
    const q = reduce(initialState('LIVE', many, [], true), { type: 'click', index: 0 });
    expect(hudScene(q).rows).toHaveLength(3);
    expect(hudScene(q).moreBelow).toBe(3);
    const detail = reduce(q, { type: 'click', index: 0 });
    expect(hudScene(detail).actions).toEqual(['APPROVE', 'SKIP', 'REJECT', 'REPLY BY VOICE']);
    expect(hudScene({ ...detail, voice: false }).actions).toEqual(['APPROVE', 'SKIP', 'REJECT']);
  });
});
