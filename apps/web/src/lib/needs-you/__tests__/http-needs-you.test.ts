import { describe, expect, it } from 'vitest';
import { BrowserLiveEventStream } from '#lib/live/browser-live-event-stream.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpNeedsYou } from '#lib/needs-you/http-needs-you.ts';
import { LiveNeedsYou } from '#lib/needs-you/live-needs-you.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';

const wire = {
  items: [
    {
      id: 'aaaaaaaa-0000-4000-8000-000000000001',
      reportedBy: '2f0f6d1e-0000-4c1a-9a51-2f1f6a3c0099',
      sessionId: 'session-1',
      agentId: null,
      kind: 'needs_input',
      question: {
        text: '<b>Which</b> path?',
        options: [{ label: 'outbox', description: 'The default' }],
      },
      where: {
        harness: 'claude-code',
        machine: 'studio-mini',
        benchId: null,
        reporterName: 'studio-mini',
      },
      openedAt: '2026-11-27T12:00:00.000+00:00',
      resolvedAt: null,
    },
  ],
};

class RecordingFetch {
  readonly calls: { url: string; init: RequestInit | undefined }[] = [];
  private readonly response: () => Response;

  constructor(props: { response: () => Response }) {
    this.response = props.response;
  }

  readonly fetch: typeof fetch = async (input, init) => {
    this.calls.push({ url: String(input), init });
    return this.response();
  };
}

describe('HttpNeedsYou', () => {
  it('lists the open items with credentials, keeping the question verbatim', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json(wire),
    });
    const needsYou = new HttpNeedsYou({
      baseUrl: 'https://api.example.test/mc',
      fetch: recording.fetch,
    });

    const items = await needsYou.listOpen();

    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/mc/api/needs-you',
    );
    expect(recording.calls[0]?.init?.credentials).toBe('include');
    expect(items[0]).toMatchObject({
      question: { text: '<b>Which</b> path?' },
    });
    expect(items[0]?.openedAt).toEqual(new Date('2026-11-27T12:00:00.000Z'));
  });

  it('rejects with Mission Control’s refusal when signed out', async () => {
    const needsYou = new HttpNeedsYou({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({
        response: () =>
          Response.json({ code: 'SIGN_IN_REQUIRED' }, { status: 401 }),
      }).fetch,
    });

    await expect(needsYou.listOpen()).rejects.toBeInstanceOf(
      MissionControlError,
    );
  });
});

describe('HttpNeedsYou asks', () => {
  it('keeps the asks an agent item carries, with a single choice by default', async () => {
    const ask = {
      context: 'Two calls before I build the list.',
      links: { repository: 'dash', pullRequest: '#412' },
      questions: [
        {
          question: 'Which layout?',
          header: 'Layout',
          options: [{ label: 'Table', preview: 'a | b' }, { label: 'Cards' }],
          recommended: 'Table',
        },
      ],
      blocking: true,
      questionId: 'c0000000-0000-4000-8000-000000000001',
      openedAt: '2026-11-27T12:03:00.000Z',
    };
    const needsYou = new HttpNeedsYou({
      baseUrl: 'https://api.example.test/mc',
      fetch: new RecordingFetch({
        response: () =>
          Response.json({ items: [{ ...wire.items[0], asks: [ask] }] }),
      }).fetch,
    });

    const [item] = await needsYou.listOpen();

    expect(item).toMatchObject({
      asks: [{ links: { pullRequest: '#412' } }],
    });
    expect(item).toMatchObject({
      asks: [{ questions: [{ multiSelect: false, recommended: 'Table' }] }],
    });
    expect(item).toMatchObject({
      asks: [{ openedAt: new Date('2026-11-27T12:03:00.000Z') }],
    });
  });
});

describe('HttpNeedsYou readQuestion', () => {
  const questionId = 'c0000000-0000-4000-8000-000000000042';
  const needsYou = (response: () => Response) => {
    const recording = new RecordingFetch({ response });
    return {
      recording,
      http: new HttpNeedsYou({
        baseUrl: 'https://api.example.test',
        fetch: recording.fetch,
      }),
    };
  };

  it('reads how a question ended with credentials', async () => {
    const { recording, http } = needsYou(() =>
      Response.json({
        status: 'answered',
        outcome: 'answered',
        answeredIn: 'dash',
        answeredAt: '2026-12-04T12:05:00.000Z',
        closedAt: '2026-12-04T12:05:00.000Z',
        answers: [{ question: 'Which layout?', selected: ['B'] }],
      }),
    );

    const read = await http.readQuestion({ questionId });

    expect(recording.calls[0]?.url).toBe(
      `https://api.example.test/api/needs-you/${questionId}/question`,
    );
    expect(recording.calls[0]?.init?.credentials).toBe('include');
    expect(read).toMatchObject({
      outcome: 'answered',
      answers: [{ selected: ['B'] }],
    });
  });

  it('rejects with the 404 Mission Control gives a question that is not the person’s', async () => {
    const { http } = needsYou(() =>
      Response.json({ code: 'QUESTION_NOT_FOUND' }, { status: 404 }),
    );

    await expect(http.readQuestion({ questionId })).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe('HttpNeedsYou dismiss', () => {
  const lost = {
    ...wire.items[0],
    id: 'aaaaaaaa-0000-4000-8000-000000000002',
    kind: 'stopped_responding',
    question: null,
    resolvedAt: '2026-11-27T12:30:00.000+00:00',
  };

  it('posts the dismissal with credentials and answers the resolved item', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json(lost),
    });
    const needsYou = new HttpNeedsYou({
      baseUrl: 'https://api.example.test/mc',
      fetch: recording.fetch,
    });

    const dismissed = await needsYou.dismiss({ id: lost.id });

    expect(recording.calls[0]?.url).toBe(
      `https://api.example.test/mc/api/needs-you/${lost.id}/dismiss`,
    );
    expect(recording.calls[0]?.init).toMatchObject({
      method: 'POST',
      credentials: 'include',
    });
    expect(dismissed).toMatchObject({
      kind: 'stopped_responding',
      resolvedAt: expect.any(Date),
    });
  });

  it('rejects with Mission Control’s code when it refuses', async () => {
    const needsYou = new HttpNeedsYou({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({
        response: () =>
          Response.json({ code: 'NEEDS_YOU_ITEM_NOT_YOURS' }, { status: 403 }),
      }).fetch,
    });

    await expect(needsYou.dismiss({ id: lost.id })).rejects.toMatchObject({
      status: 403,
      code: 'NEEDS_YOU_ITEM_NOT_YOURS',
    });
  });
});

const hidden = {
  id: '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c0001',
  provider: 'github',
  author: 'Grace Example',
  excerpt: 'Could you review the cart change before Friday?',
  url: 'https://github.com/acme-widgets/storefront/issues/3#issuecomment-1',
  subject: 'acme-widgets/storefront#3 Fix the cart',
  mentionedAt: '2026-11-27T11:00:00.000+00:00',
  shown: false,
  override: 'hide',
  verdict: {
    outcome: 'classified',
    fallbackReason: null,
    actionableProbability: 0.9,
    urgency: 3,
    model: 'gpt-6-luna',
    decidedAt: '2026-11-27T11:05:00.000+00:00',
  },
};

describe('HttpNeedsYou dismissMention', () => {
  it('posts the provider and id of the mention with credentials and answers it hidden', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json(hidden),
    });
    const needsYou = new HttpNeedsYou({
      baseUrl: 'https://api.example.test/mc',
      fetch: recording.fetch,
    });

    const dismissed = await needsYou.dismissMention({
      provider: 'github',
      externalId: 'IC_kwDOExample1',
    });

    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/mc/mentions/dismiss',
    );
    expect(recording.calls[0]?.init).toMatchObject({
      method: 'POST',
      credentials: 'include',
      body: JSON.stringify({
        provider: 'github',
        externalId: 'IC_kwDOExample1',
      }),
    });
    expect(dismissed).toMatchObject({ shown: false, override: 'hide' });
  });
});

describe('LiveNeedsYou dismissing a mention over HTTP', () => {
  it('drops the item from the feed at once when the dismissal is accepted, and keeps it when refused', async () => {
    const mentioned = SampleNeedsYouItems.mention({
      id: 'aaaaaaaa-0000-4000-8000-000000000020',
      openedAt: '2026-11-27T12:05:00.000Z',
    });
    let accept = false;
    const needsYou = new HttpNeedsYou({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({
        response: () =>
          accept
            ? Response.json(hidden)
            : Response.json({ code: 'UNAVAILABLE' }, { status: 503 }),
      }).fetch,
    });
    const feed = new LiveNeedsYou({
      initial: [mentioned],
      stream: new BrowserLiveEventStream({
        baseUrl: 'https://api.example.test',
      }),
      reads: needsYou,
      dismissals: needsYou,
      answers: needsYou,
    });

    await expect(feed.dismissMention(mentioned)).rejects.toBeInstanceOf(
      MissionControlError,
    );
    expect(feed.items).toEqual([mentioned]);

    accept = true;
    await feed.dismissMention(mentioned);

    expect(feed.items).toEqual([]);
  });

  it('rejects with Mission Control’s code when it refuses', async () => {
    const needsYou = new HttpNeedsYou({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({
        response: () =>
          Response.json({ code: 'MENTION_NOT_FOUND' }, { status: 404 }),
      }).fetch,
    });

    await expect(
      needsYou.dismissMention({ provider: 'github', externalId: 'IC_gone' }),
    ).rejects.toMatchObject({ status: 404, code: 'MENTION_NOT_FOUND' });
  });
});
