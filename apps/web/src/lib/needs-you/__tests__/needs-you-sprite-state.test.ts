import { describe, expect, it } from 'vitest';
import { NeedsYouSpriteState } from '#lib/needs-you/needs-you-sprite-state.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';

describe('NeedsYouSpriteState', () => {
  it('rings an agent that needs input', () => {
    const asked = SampleNeedsYouItems.open({
      id: 'aaaaaaaa-0000-4000-8000-000000000001',
      openedAt: '2026-11-27T12:00:00.000Z',
    });

    expect(NeedsYouSpriteState.of(asked)).toBe('needs-you');
  });

  it('greys a session that stopped responding', () => {
    const stopped = SampleNeedsYouItems.stopped({
      id: 'aaaaaaaa-0000-4000-8000-000000000003',
      openedAt: '2026-11-27T12:05:00.000Z',
    });

    expect(NeedsYouSpriteState.of(stopped)).toBe('lost');
  });
});
