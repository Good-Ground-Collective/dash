import {
  CheckJobLogsForbiddenError,
  CheckJobLogsRateLimitedError,
  CheckJobNotFoundError,
  checkJobReportSchema,
} from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeCheckJobLogs } from '#src/github-feed/__tests__/support/fake-check-job-logs.ts';
import {
  adaId,
  fixedNow,
  graceId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubFeedHarness } from '#src/github-feed/__tests__/support/github-feed-harness.ts';
import { ServedGithubFeed } from '#src/github-feed/__tests__/support/served-github-feed.ts';
import {
  excerptlessReportLifetimeMs,
  jobReportLifetimeMs,
} from '#src/github-feed/services/check-job-reader/job-report-cache.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
});

afterEach(async () => {
  await ServedGithubFeed.stopAll();
  vi.useRealTimers();
});

class Served {
  static async job(props: {
    harness: GithubFeedHarness;
    userId?: string | null;
    jobId?: number;
  }) {
    const userId = props.userId === undefined ? adaId : props.userId;
    return (await props.harness.start()).inject({
      url: `/integrations/github/check-jobs/${String(props.jobId ?? 11)}`,
      headers: userId === null ? {} : GithubFeedHarness.cookie(userId),
    });
  }
}

describe('GET /integrations/github/check-jobs/:jobId', () => {
  it('needs a signed-in person', async () => {
    const harness = await ServedGithubFeed.synced();

    const response = await Served.job({ harness, userId: null });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'SIGN_IN_REQUIRED' });
  });

  it('serves the job of one of her connections, read as that connection’s installation', async () => {
    const harness = await ServedGithubFeed.synced();

    const response = await Served.job({ harness });

    expect(response.statusCode).toBe(200);
    expect(checkJobReportSchema.parse(response.json())).toEqual(
      FakeCheckJobLogs.failedBuild(),
    );
    expect(harness.jobs.queries).toEqual([
      { installationId: '42', repository: 'acme/app', jobId: 11 },
    ]);
  });

  it('serves a job of one of her pull requests', async () => {
    const harness = await ServedGithubFeed.synced();

    const response = await Served.job({ harness, jobId: 12 });

    expect(response.statusCode).toBe(200);
    expect(harness.jobs.queries[0]).toMatchObject({ jobId: 12 });
  });
});

describe('GET /integrations/github/check-jobs/:jobId authorization', () => {
  it('answers 404 for a job of a connection another person made, without asking GitHub', async () => {
    const harness = await ServedGithubFeed.synced();

    const response = await Served.job({ harness, userId: graceId });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'CHECK_JOB_NOT_FOUND' });
    expect(harness.jobs.queries).toEqual([]);
  });

  it('answers 404 for a job none of her stored checks names', async () => {
    const harness = await ServedGithubFeed.synced();

    const response = await Served.job({ harness, jobId: 999 });

    expect(response.statusCode).toBe(404);
    expect(harness.jobs.queries).toEqual([]);
  });

  it('answers 404 when GitHub no longer has the job', async () => {
    const harness = await ServedGithubFeed.synced();
    harness.jobs.failure = new CheckJobNotFoundError({
      repository: 'acme/app',
      jobId: 11,
    });

    const response = await Served.job({ harness });

    expect(response.statusCode).toBe(404);
  });

  it('does not hand a held report to a person who may not read the job', async () => {
    const harness = await ServedGithubFeed.synced();
    await Served.job({ harness });

    const response = await Served.job({ harness, userId: graceId });

    expect(response.statusCode).toBe(404);
  });
});

describe('GET /integrations/github/check-jobs/:jobId permission', () => {
  it('answers 403 with a message the page can show when the App may not read logs', async () => {
    const harness = await ServedGithubFeed.synced();
    harness.jobs.failure = new CheckJobLogsForbiddenError({
      repository: 'acme/app',
    });

    const response = await Served.job({ harness });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      code: 'CHECK_LOGS_FORBIDDEN',
      message: 'Dash can’t read logs for this repo',
    });
  });

  it('asks GitHub again after a refusal', async () => {
    const harness = await ServedGithubFeed.synced();
    harness.jobs.failure = new CheckJobLogsForbiddenError({
      repository: 'acme/app',
    });
    await Served.job({ harness });
    harness.jobs.failure = null;

    const response = await Served.job({ harness });

    expect(response.statusCode).toBe(200);
    expect(harness.jobs.queries).toHaveLength(2);
  });
});

describe('GET /integrations/github/check-jobs/:jobId rate limiting', () => {
  it('answers 429 with a message the page can show when GitHub is limiting the App', async () => {
    const harness = await ServedGithubFeed.synced();
    harness.jobs.failure = new CheckJobLogsRateLimitedError({
      repository: 'acme/app',
    });

    const response = await Served.job({ harness });

    expect(response.statusCode).toBe(429);
    expect(response.json()).toMatchObject({
      code: 'CHECK_LOGS_RATE_LIMITED',
      message: 'GitHub is rate-limiting Dash; try again shortly',
    });
  });
});

describe('GET /integrations/github/check-jobs/:jobId caching', () => {
  it('reads GitHub once for ten minutes, then again', async () => {
    const harness = await ServedGithubFeed.synced();

    await Served.job({ harness });
    vi.setSystemTime(fixedNow.getTime() + jobReportLifetimeMs - 1);
    await Served.job({ harness });
    expect(harness.jobs.queries).toHaveLength(1);

    vi.setSystemTime(fixedNow.getTime() + jobReportLifetimeMs);
    await Served.job({ harness });
    expect(harness.jobs.queries).toHaveLength(2);
  });

  it('holds a report without a log excerpt for one minute, then reads GitHub again', async () => {
    const harness = await ServedGithubFeed.synced();
    const report = FakeCheckJobLogs.failedBuild();
    harness.jobs.report = {
      ...report,
      failingStep: { number: 2, name: 'Test', logTail: null },
    };

    await Served.job({ harness });
    harness.jobs.report = report;
    vi.setSystemTime(fixedNow.getTime() + excerptlessReportLifetimeMs - 1);
    await Served.job({ harness });
    expect(harness.jobs.queries).toHaveLength(1);

    vi.setSystemTime(fixedNow.getTime() + excerptlessReportLifetimeMs);
    const later = await Served.job({ harness });

    expect(later.json()).toMatchObject({
      failingStep: { logTail: report.failingStep?.logTail },
    });
    expect(harness.jobs.queries).toHaveLength(2);
  });

  it('holds a report of a job that has no failing step', async () => {
    const harness = await ServedGithubFeed.synced();
    harness.jobs.report = {
      ...FakeCheckJobLogs.failedBuild(),
      conclusion: 'cancelled',
      failingStep: null,
    };

    await Served.job({ harness });
    await Served.job({ harness });

    expect(harness.jobs.queries).toHaveLength(1);
  });
});
