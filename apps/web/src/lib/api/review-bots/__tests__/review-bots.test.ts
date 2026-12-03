import { describe, expect, it } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpReviewBots } from '#lib/api/review-bots/review-bots.ts';

const connectionId = '10000000-0000-4000-8000-000000000001';
const list = { logins: ['acme-review-bot'], saved: true };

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

describe('HttpReviewBots', () => {
  it('reads GET of the connection’s review bots with credentials', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json(list),
    });
    const client = new HttpReviewBots({
      baseUrl: 'https://api.example.test/mc',
      fetch: recording.fetch,
    });

    await expect(client.read({ connectionId })).resolves.toEqual(list);

    expect(recording.calls[0]?.url).toBe(
      `https://api.example.test/mc/integrations/github/connections/${connectionId}/review-bots`,
    );
    expect(recording.calls[0]?.init?.credentials).toBe('include');
  });

  it('puts the whole list and answers it as saved', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json({ logins: [], saved: true }),
    });
    const client = new HttpReviewBots({
      baseUrl: 'https://api.example.test',
      fetch: recording.fetch,
    });

    const answered = await client.replace({ connectionId, logins: [] });

    expect(answered).toEqual({ logins: [], saved: true });
    expect(recording.calls[0]?.init?.method).toBe('PUT');
    expect(recording.calls[0]?.init?.body).toBe('{"logins":[]}');
  });

  it('rejects with Mission Control’s refusal', async () => {
    const client = new HttpReviewBots({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({
        response: () =>
          Response.json({ code: 'CONNECTION_NOT_FOUND' }, { status: 404 }),
      }).fetch,
    });

    await expect(client.read({ connectionId })).rejects.toMatchObject({
      constructor: MissionControlError,
      status: 404,
      code: 'CONNECTION_NOT_FOUND',
    });
  });
});
