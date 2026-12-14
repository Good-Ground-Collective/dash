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

describe('StudioRoutes stepping back after Send', () => {
  const stops = {
    home: { kind: 'home' },
    modal: { kind: 'modal', questionId: 'plain' },
    studio: { kind: 'studio', href: '/questions/next?artifact=a' },
  } as const;

  it.each([
    ['home', true],
    ['modal', true],
    ['studio', false],
  ] as const)(
    'for a Studio opened from the stack on Home, the next stop %s steps back: %s',
    (kind, expected) => {
      expect(
        StudioRoutes.stepsBack({
          stop: stops[kind],
          fromQuestions: true,
          returnsHome: true,
        }),
      ).toBe(expected);
    },
  );

  it.each([
    ['opened from somewhere other than the stack', false, true],
    ['not opened from Home', true, false],
    ['neither', false, false],
  ] as const)(
    'does not step back when Studio was %s',
    (_, fromQuestions, returnsHome) => {
      expect(
        StudioRoutes.stepsBack({
          stop: stops.home,
          fromQuestions,
          returnsHome,
        }),
      ).toBe(false);
    },
  );
});

describe('StudioRoutes choosing the next waiting question', () => {
  it('skips a card that is no longer waiting and picks the first one still waiting after the sent card', () => {
    const closed = { item, ask: { ...ask, questionId: 'closed' } };
    const third = { item, ask: { ...ask, questionId: 'third' } };
    const fourth = { item, ask: { ...ask, questionId: 'fourth' } };

    expect(
      StudioRoutes.after({
        cards: [closed, sentCard, third, fourth],
        sentId: 'sent',
        position: 1,
        isWaiting: (questionId) => questionId !== 'closed',
      }),
    ).toMatchObject({
      kind: 'studio',
      href: expect.stringContaining('/questions/third?'),
    });
  });

  it('wraps round to a waiting card before the sent one', () => {
    const first = { item, ask: { ...ask, questionId: 'first' } };

    expect(
      StudioRoutes.after({
        cards: [first, sentCard],
        sentId: 'sent',
        position: 1,
      }),
    ).toMatchObject({ kind: 'studio' });
  });

  it('takes the card in the place of the sent one when it has already left the deck', () => {
    expect(
      StudioRoutes.after({
        cards: [plainCard, artifactCard],
        sentId: 'gone',
        position: 1,
      }),
    ).toMatchObject({ kind: 'studio' });
  });
});

describe('StudioRoutes telling a plain click from a modified one', () => {
  // SAFETY: isPlainClick reads only button and the four modifier flags, all of which the stand-in sets.
  const click = (init: Partial<MouseEvent> = {}): MouseEvent =>
    ({
      button: 0,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      ...init,
    }) as MouseEvent;

  it('is plain for the primary button alone', () => {
    expect(StudioRoutes.isPlainClick(click())).toBe(true);
  });

  it.each([
    ['Ctrl', { ctrlKey: true }],
    ['Meta', { metaKey: true }],
    ['Shift', { shiftKey: true }],
    ['Alt', { altKey: true }],
    ['middle button', { button: 1 }],
  ])('is not plain with %s', (_name, init) => {
    expect(StudioRoutes.isPlainClick(click(init))).toBe(false);
  });
});
