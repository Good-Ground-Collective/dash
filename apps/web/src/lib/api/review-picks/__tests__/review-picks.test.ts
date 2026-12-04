import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import {
  baseUrl,
  Calls,
  wire,
} from '#lib/api/review-picks/__tests__/support/review-picks-wire.ts';
import { ReviewPicksRefusal } from '#lib/api/review-picks/review-picks-errors.ts';
import { HttpReviewPicks } from '#lib/api/review-picks/review-picks.ts';

describe('HttpReviewPicks read', () => {
  it('reads the picks with credentials, the id encoded into the path, and turns timestamps into dates', async () => {
    const calls = new Calls();
    const client = new HttpReviewPicks({
      baseUrl,
      fetch: calls.fetching(() => Response.json(wire)),
    });

    const report = await client.read('acme-labs/api/pull/405');

    expect(calls.seen[0]?.url).toBe(
      'https://api.example.test/review-picks/acme-labs%2Fapi%2Fpull%2F405',
    );
    expect(calls.seen[0]?.init?.credentials).toBe('include');
    expect(report.budget.resetsAt).toEqual(new Date('2027-01-01T05:00:00Z'));
    expect(report.picks?.picks[0]?.moreLines).toBe(4);
  });

  it('rejects with Mission Control’s status and code', async () => {
    const client = new HttpReviewPicks({
      baseUrl,
      fetch: new Calls().fetching(() =>
        Response.json({ code: 'PULL_REQUEST_NOT_FOUND' }, { status: 404 }),
      ),
    });

    await expect(client.read('PR_1')).rejects.toMatchObject({
      status: 404,
      code: 'PULL_REQUEST_NOT_FOUND',
    });
  });

  it('rejects an answer that breaks the contract', async () => {
    const client = new HttpReviewPicks({
      baseUrl,
      fetch: new Calls().fetching(() => Response.json({ configured: 'yes' })),
    });

    await expect(client.read('PR_1')).rejects.toThrow();
  });
});

describe('HttpReviewPicks reEvaluate', () => {
  it('posts to the re-evaluate path with credentials and returns the queued answer', async () => {
    const calls = new Calls();
    const client = new HttpReviewPicks({
      baseUrl,
      fetch: calls.fetching(() =>
        Response.json({ status: 'queued' }, { status: 202 }),
      ),
    });

    await expect(client.reEvaluate('PR_1')).resolves.toEqual({
      status: 'queued',
    });
    expect(calls.seen[0]?.url).toBe(
      'https://api.example.test/review-picks/PR_1/re-evaluate',
    );
    expect(calls.seen[0]?.init?.method).toBe('POST');
    expect(calls.seen[0]?.init?.credentials).toBe('include');
  });
});

describe('HttpReviewPicks reEvaluate answers', () => {
  it('does not take a 200 for a queued run', async () => {
    const client = new HttpReviewPicks({
      baseUrl,
      fetch: new Calls().fetching(() =>
        Response.json({ status: 'queued' }, { status: 200 }),
      ),
    });

    await expect(client.reEvaluate('PR_1')).rejects.toMatchObject({
      status: 200,
    });
  });
});

describe('HttpReviewPicks pull ids', () => {
  it('rejects a pull id longer than Mission Control accepts without calling it', async () => {
    const calls = new Calls();
    const client = new HttpReviewPicks({
      baseUrl,
      fetch: calls.fetching(() => Response.json({ status: 'queued' })),
    });
    const tooLong = 'P'.repeat(101);

    await expect(client.read(tooLong)).rejects.toBeInstanceOf(z.ZodError);
    await expect(client.reEvaluate(tooLong)).rejects.toBeInstanceOf(z.ZodError);
    expect(calls.seen).toHaveLength(0);
  });

  it('accepts a pull id of exactly 100 characters', async () => {
    const client = new HttpReviewPicks({
      baseUrl,
      fetch: new Calls().fetching(() =>
        Response.json({ status: 'queued' }, { status: 202 }),
      ),
    });

    await expect(client.reEvaluate('P'.repeat(100))).resolves.toEqual({
      status: 'queued',
    });
  });
});

describe('HttpReviewPicks reEvaluate refusals', () => {
  it('carries the retry-after wait of a rate-limited click', async () => {
    const client = new HttpReviewPicks({
      baseUrl,
      fetch: new Calls().fetching(() =>
        Response.json(
          { code: 'REVIEW_PICKS_RATE_LIMITED', message: 'Slow down' },
          { status: 429, headers: { 'retry-after': '240' } },
        ),
      ),
    });

    await expect(client.reEvaluate('PR_1')).rejects.toBeInstanceOf(
      ReviewPicksRefusal,
    );
    await expect(client.reEvaluate('PR_1')).rejects.toBeInstanceOf(
      MissionControlError,
    );
    await expect(client.reEvaluate('PR_1')).rejects.toMatchObject({
      status: 429,
      code: 'REVIEW_PICKS_RATE_LIMITED',
      retryAfterSeconds: 240,
      resetsAt: null,
    });
  });

  it('carries the reset date of a spent budget', async () => {
    const client = new HttpReviewPicks({
      baseUrl,
      fetch: new Calls().fetching(() =>
        Response.json(
          {
            code: 'REVIEW_PICKS_BUDGET_USED',
            message: 'Used up',
            resetsAt: '2027-01-01T05:00:00.000Z',
          },
          { status: 409 },
        ),
      ),
    });

    await expect(client.reEvaluate('PR_1')).rejects.toMatchObject({
      status: 409,
      code: 'REVIEW_PICKS_BUDGET_USED',
      resetsAt: new Date('2027-01-01T05:00:00Z'),
      retryAfterSeconds: null,
    });
  });

  it('keeps a refusal with no extras and no JSON body readable', async () => {
    const client = new HttpReviewPicks({
      baseUrl,
      fetch: new Calls().fetching(
        () => new Response('bad gateway', { status: 502 }),
      ),
    });

    await expect(client.reEvaluate('PR_1')).rejects.toMatchObject({
      status: 502,
      retryAfterSeconds: null,
      resetsAt: null,
    });
  });
});

describe('HttpReviewPicks readBudget', () => {
  it('reads GET /review-picks/budget with credentials and turns the reset into a date', async () => {
    const calls = new Calls();
    const report = {
      configured: true,
      budget: {
        month: '2026-12',
        spentUsd: 2.5,
        capUsd: 10,
        reached: false,
        resetsAt: '2027-01-01T05:00:00.000Z',
      },
      stoppedBecause: null,
    };
    const client = new HttpReviewPicks({
      baseUrl,
      fetch: calls.fetching(() => Response.json(report)),
    });

    const read = await client.readBudget();

    expect(calls.seen[0]?.url).toBe(
      'https://api.example.test/review-picks/budget',
    );
    expect(calls.seen[0]?.init?.credentials).toBe('include');
    expect(read.budget.capUsd).toBe(10);
    expect(read.budget.resetsAt).toEqual(new Date('2027-01-01T05:00:00Z'));
  });

  it('rejects with Mission Control’s status when signed out', async () => {
    const client = new HttpReviewPicks({
      baseUrl,
      fetch: new Calls().fetching(() =>
        Response.json({ code: 'SIGN_IN_REQUIRED' }, { status: 401 }),
      ),
    });

    await expect(client.readBudget()).rejects.toMatchObject({ status: 401 });
  });
});
