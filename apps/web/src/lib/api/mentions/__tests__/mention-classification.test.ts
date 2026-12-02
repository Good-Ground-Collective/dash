import { describe, expect, it } from 'vitest';
import { HttpMentionClassification } from '#lib/api/mentions/mention-classification.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

const mention = {
  id: '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c0001',
  provider: 'github',
  author: 'Grace Example',
  excerpt: 'Thanks for the fix!',
  url: 'https://github.com/acme-widgets/storefront/issues/3#issuecomment-1',
  subject: 'acme-widgets/storefront#3 Fix the cart',
  mentionedAt: '2026-12-01T11:00:00.000Z',
  shown: false,
  override: null,
  verdict: {
    outcome: 'classified',
    fallbackReason: null,
    actionableProbability: 0.12,
    urgency: 1,
    model: 'gpt-6-luna',
    decidedAt: '2026-12-01T11:05:00.000Z',
  },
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

describe('HttpMentionClassification', () => {
  it('reads GET /mentions/filtered with credentials and parses the times', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json({ threshold: 0.7, mentions: [mention] }),
    });
    const client = new HttpMentionClassification({
      baseUrl: 'https://api.example.test/mc',
      fetch: recording.fetch,
    });

    const filtered = await client.readFiltered();

    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/mc/mentions/filtered',
    );
    expect(recording.calls[0]?.init?.credentials).toBe('include');
    expect(filtered.mentions[0]?.verdict.decidedAt).toEqual(
      new Date('2026-12-01T11:05:00.000Z'),
    );
  });

  it('puts the decision on the mention and answers it as it now stands', async () => {
    const recording = new RecordingFetch({
      response: () =>
        Response.json({ ...mention, shown: true, override: 'show' }),
    });
    const client = new HttpMentionClassification({
      baseUrl: 'https://api.example.test',
      fetch: recording.fetch,
    });

    const changed = await client.choose({ id: mention.id, decision: 'show' });

    expect(recording.calls[0]?.url).toBe(
      `https://api.example.test/mentions/${mention.id}/override`,
    );
    expect(recording.calls[0]?.init).toMatchObject({
      method: 'PUT',
      credentials: 'include',
      body: JSON.stringify({ decision: 'show' }),
    });
    expect(changed).toMatchObject({ shown: true, override: 'show' });
  });
});

describe('HttpMentionClassification reading the budget and refusals', () => {
  it('reads the month’s budget standing', async () => {
    const report = {
      configured: true,
      budget: { month: '2026-12', spentUsd: 0.5, capUsd: 5, reached: false },
      stoppedBecause: null,
    };
    const client = new HttpMentionClassification({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({ response: () => Response.json(report) })
        .fetch,
    });

    await expect(client.readReport()).resolves.toEqual(report);
  });

  it('rejects with a MissionControlError when Mission Control refuses', async () => {
    const client = new HttpMentionClassification({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({
        response: () =>
          Response.json(
            { code: 'MENTION_NOT_FOUND', message: 'No' },
            { status: 404 },
          ),
      }).fetch,
    });

    await expect(
      client.choose({ id: mention.id, decision: 'hide' }),
    ).rejects.toBeInstanceOf(MissionControlError);
  });

  it('refuses an answer that is not the documented shape', async () => {
    const client = new HttpMentionClassification({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({
        response: () => Response.json({ mentions: [{ id: 'nope' }] }),
      }).fetch,
    });

    await expect(client.readFiltered()).rejects.toBeInstanceOf(Error);
  });
});
