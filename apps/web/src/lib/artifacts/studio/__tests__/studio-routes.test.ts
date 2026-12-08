import { describe, expect, it } from 'vitest';
import { StudioRoutes } from '#lib/artifacts/studio/studio-routes.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';

const item = SampleNeedsYouItems.questionWithArtifacts({
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  openedAt: '2026-12-04T11:56:00.000Z',
});
const [ask] = item.asks;
if (ask === undefined) throw new Error('The sample has an ask');

const artifactCard: OpenQuestion = { item, ask };
const plainCard: OpenQuestion = {
  item,
  ask: { ...ask, questionId: 'plain', artifacts: undefined },
};
const sentCard: OpenQuestion = { item, ask: { ...ask, questionId: 'sent' } };

describe('StudioRoutes opening and returning', () => {
  it('opens Studio from a card on a desktop screen and keeps the sheet on a phone', () => {
    expect(StudioRoutes.opensStudio({ phone: false })).toBe(true);
    expect(StudioRoutes.opensStudio({ phone: true })).toBe(false);
  });

  it('links to the question and names the artifact when there is one', () => {
    expect(StudioRoutes.href({ questionId: 'q1', artifactId: 'a 1' })).toBe(
      '/questions/q1?artifact=a%201',
    );
    expect(StudioRoutes.href({ questionId: 'q1' })).toBe('/questions/q1');
  });

  it('returns to the page the person came from, else to the fallback', () => {
    const origin = 'https://dash.test';
    const fallback = '/?needsYou=open';

    expect(
      StudioRoutes.backHref({
        from: new URL('/objectives/x?tab=1', origin),
        origin,
        fallback,
      }),
    ).toBe('/objectives/x?tab=1');
    expect(StudioRoutes.backHref({ from: null, origin, fallback })).toBe(
      fallback,
    );
    expect(
      StudioRoutes.backHref({
        from: new URL('/questions/q2', origin),
        origin,
        fallback,
      }),
    ).toBe(fallback);
    expect(
      StudioRoutes.backHref({
        from: new URL('/x', 'https://elsewhere.test'),
        origin,
        fallback,
      }),
    ).toBe(fallback);
  });
});

describe('StudioRoutes after Send', () => {
  it('goes to Studio on the next question when it has an artifact', () => {
    const next = StudioRoutes.after({
      cards: [sentCard, artifactCard],
      sentId: 'sent',
      position: 0,
    });

    expect(next.kind).toBe('studio');
    expect(next).toMatchObject({
      href: expect.stringContaining(`/questions/${ask.questionId}?artifact=`),
    });
  });

  it('opens the question modal on a next question with no artifact', () => {
    expect(
      StudioRoutes.after({ cards: [plainCard], sentId: 'sent', position: 0 }),
    ).toEqual({ kind: 'modal', questionId: 'plain' });
  });

  it('lands on Home when nothing else is waiting', () => {
    expect(
      StudioRoutes.after({ cards: [sentCard], sentId: 'sent', position: 0 }),
    ).toEqual({ kind: 'home' });
    expect(
      StudioRoutes.after({ cards: [], sentId: 'sent', position: 0 }),
    ).toEqual({ kind: 'home' });
  });
});
