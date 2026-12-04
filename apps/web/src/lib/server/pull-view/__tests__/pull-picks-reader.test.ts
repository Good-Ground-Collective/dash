import { afterEach, describe, expect, it, vi } from 'vitest';
import { MissionControlPullPicksReader } from '#lib/server/pull-view/pull-picks-reader.ts';

const report = {
  configured: true,
  budget: { reached: false, resetsAt: '2027-01-01T12:00:00.000Z' },
  stoppedBecause: null,
  headSha: 'a1b2c3d',
  picks: null,
};

const reader = new MissionControlPullPicksReader({
  apiBaseUrl: 'https://api.example.test',
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlPullPicksReader', () => {
  it('returns the report Mission Control sent for the pull request', async () => {
    const requested: string[] = [];

    const state = await reader.read({
      id: 'PR_1',
      fetch: async (input) => {
        requested.push(String(input));
        return Response.json(report);
      },
    });

    expect(state).toMatchObject({
      status: 'loaded',
      report: { configured: true, picks: null },
    });
    expect(requested).toEqual(['https://api.example.test/review-picks/PR_1']);
  });

  it('returns a failed state with a notice, never a thrown error, for a refusal', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const state = await reader.read({
      id: 'PR_1',
      fetch: async () =>
        Response.json({ code: 'PULL_REQUEST_NOT_FOUND' }, { status: 404 }),
    });

    expect(state).toEqual({
      status: 'failed',
      message: 'The lines picked for this pull request could not be loaded.',
    });
  });

  it('returns a failed state when the answer breaks the contract or the call throws', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const broken = await reader.read({
      id: 'PR_1',
      fetch: async () => Response.json({ configured: 'yes' }),
    });
    const thrown = await reader.read({
      id: 'PR_1',
      fetch: () => Promise.reject(new TypeError('network down')),
    });

    expect(broken.status).toBe('failed');
    expect(thrown.status).toBe('failed');
  });
});
