import { describe, expect, it } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpReviewSnoozes } from '#lib/api/review-snoozes/review-snoozes.ts';

const until = new Date('2026-12-01T14:00:00.000Z');

class RecordingFetch {
  readonly calls: { url: string; init: RequestInit | undefined }[] = [];

  readonly fetch: typeof fetch = async (input, init) => {
    this.calls.push({ url: String(input), init });
    return Response.json({
      pullRequestId: 'PR_1',
      snoozedUntil: init?.method === 'PUT' ? until.toISOString() : null,
    });
  };

  static client(recording: RecordingFetch): HttpReviewSnoozes {
    return new HttpReviewSnoozes({
      baseUrl: 'https://api.example.test/mc',
      fetch: recording.fetch,
    });
  }
}

describe('HttpReviewSnoozes', () => {
  it('snoozes with the head shown and an absolute end, with credentials', async () => {
    const recording = new RecordingFetch();

    const result = await RecordingFetch.client(recording).snooze({
      pullRequestId: 'PR_1',
      headSha: 'sha1',
      until,
    });

    expect(result).toEqual({
      pullRequestId: 'PR_1',
      snoozedUntil: until.toISOString(),
    });
    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/mc/integrations/github/review-requests/PR_1/snooze',
    );
    expect(recording.calls[0]?.init).toMatchObject({
      method: 'PUT',
      credentials: 'include',
      body: JSON.stringify({ headSha: 'sha1', until: until.toISOString() }),
    });
  });

  it('unsnoozes, encoding the pull request id', async () => {
    const recording = new RecordingFetch();

    const result = await RecordingFetch.client(recording).unsnooze({
      pullRequestId: 'PR 1',
    });

    expect(result.snoozedUntil).toBeNull();
    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/mc/integrations/github/review-requests/PR%201/snooze',
    );
    expect(recording.calls[0]?.init).toMatchObject({
      method: 'DELETE',
      credentials: 'include',
      body: null,
    });
  });

  it('rejects with Mission Control’s code when it refuses', async () => {
    const client = new HttpReviewSnoozes({
      baseUrl: 'https://api.example.test',
      fetch: async () =>
        Response.json({ code: 'SNOOZE_IN_PAST' }, { status: 400 }),
    });

    await expect(
      client.snooze({ pullRequestId: 'PR_1', headSha: 'sha1', until }),
    ).rejects.toBeInstanceOf(MissionControlError);
    await expect(
      client.snooze({ pullRequestId: 'PR_1', headSha: 'sha1', until }),
    ).rejects.toMatchObject({ code: 'SNOOZE_IN_PAST' });
  });
});
