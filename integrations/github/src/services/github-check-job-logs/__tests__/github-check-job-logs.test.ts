import {
  CheckJobLogsForbiddenError,
  CheckJobLogsRateLimitedError,
  CheckJobNotFoundError,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import {
  failedJob,
  FakeGithubActions,
} from '#src/__tests__/support/fake-github-actions.ts';

const query = { installationId: '42', repository: 'acme/app', jobId: 11 };

const log = [
  '2026-11-26T10:00:05.0000000Z running tests',
  '2026-11-26T10:00:06.0000000Z ##[error]Process completed with exit code 1.',
].join('\n');

describe('GithubCheckJobLogs reading', () => {
  it('reports the job, its run and commit, its steps and the end of the failing step’s log', async () => {
    const github = new FakeGithubActions();
    github.log = log;

    await expect(github.logs().read(query)).resolves.toEqual({
      jobName: 'build',
      jobUrl: 'https://github.com/acme/app/actions/runs/9/job/11',
      runNumber: 41,
      runUrl: 'https://github.com/acme/app/actions/runs/9',
      branch: 'main',
      headSha: 'c0ffee2',
      conclusion: 'failure',
      commitMessage: 'Fix the login redirect',
      startedAt: '2026-11-26T10:00:00Z',
      steps: [
        {
          number: 1,
          name: 'Install',
          conclusion: 'success',
          durationSeconds: 3,
        },
        { number: 2, name: 'Test', conclusion: 'failure', durationSeconds: 3 },
        {
          number: 3,
          name: 'Deploy',
          conclusion: 'skipped',
          durationSeconds: null,
        },
      ],
      failingStep: {
        number: 2,
        name: 'Test',
        logTail: [
          'running tests',
          '##[error]Process completed with exit code 1.',
        ],
      },
    });
  });
});

describe('GithubCheckJobLogs requests', () => {
  it('reads as the installation, the job, then its run, then the log', async () => {
    const github = new FakeGithubActions();
    github.log = log;

    await github.logs().read(query);

    expect(
      github.calls.filter(({ path }) => !path.endsWith('/access_tokens')),
    ).toEqual([
      expect.objectContaining({
        path: '/repos/acme/app/actions/jobs/11',
        authorization: 'token ghs_installation',
        apiVersion: null,
      }),
      expect.objectContaining({
        path: '/repos/acme/app/actions/runs/9',
        authorization: 'token ghs_installation',
        apiVersion: null,
      }),
      expect.objectContaining({
        path: '/repos/acme/app/actions/jobs/11/steps/2/logs',
        authorization: 'token ghs_installation',
        apiVersion: '2026-03-10',
      }),
    ]);
  });
});

describe('GithubCheckJobLogs logs', () => {
  it('reads a log that arrives as bytes', async () => {
    const github = new FakeGithubActions();
    github.log = new TextEncoder().encode(log).buffer;

    const report = await github.logs().read(query);

    expect(report.failingStep?.logTail).toContain('running tests');
  });

  it('requests only the failing custom-named step when steps share a second', async () => {
    const time = '2026-11-26T10:00:05Z';
    const github = new FakeGithubActions();
    github.job = {
      ...failedJob,
      steps: failedJob.steps.map((step) => ({
        ...step,
        name: step.number === 2 ? 'Smoke tests' : step.name,
        started_at: time,
        completed_at: time,
      })),
    };
    github.log = [
      '2026-11-26T10:00:05.2000000Z smoke test failed, token ***',
      '2026-11-26T10:00:05.3000000Z ##[error]Process completed with exit code 1.',
    ].join('\n');

    const report = await github.logs().read(query);

    expect(github.calls.at(-1)).toMatchObject({
      path: '/repos/acme/app/actions/jobs/11/steps/2/logs',
      authorization: 'token ghs_installation',
      apiVersion: '2026-03-10',
    });
    expect(report.failingStep).toMatchObject({
      name: 'Smoke tests',
      logTail: [
        'smoke test failed, token ***',
        '##[error]Process completed with exit code 1.',
      ],
    });
  });
});

describe('GithubCheckJobLogs log availability', () => {
  it('fetches the first failure when more than one step fails', async () => {
    const github = new FakeGithubActions();
    github.job = {
      ...failedJob,
      steps: failedJob.steps.map((step) =>
        step.number === 3 ? { ...step, conclusion: 'failure' } : step,
      ),
    };
    github.log = log;

    const report = await github.logs().read(query);

    expect(report.failingStep?.number).toBe(2);
    expect(github.calls.at(-1)?.path).toBe(
      '/repos/acme/app/actions/jobs/11/steps/2/logs',
    );
  });

  it('does not fetch a log when no step failed', async () => {
    const github = new FakeGithubActions();
    github.job = {
      ...failedJob,
      steps: failedJob.steps.map((step) => ({
        ...step,
        conclusion: 'success',
      })),
    };

    const report = await github.logs().read(query);

    expect(report.failingStep).toBeNull();
    expect(github.calls.some(({ path }) => path.endsWith('/logs'))).toBe(false);
  });

  it.each([404, 410])(
    'reports a log GitHub keeps neither by step nor for the whole job as having no tail (%i)',
    async (status) => {
      const github = new FakeGithubActions()
        .answerWith({ route: 'log', status })
        .answerWith({ route: 'jobLog', status });

      const report = await github.logs().read(query);

      expect(report.failingStep).toMatchObject({ name: 'Test', logTail: null });
    },
  );
});

describe('GithubCheckJobLogs refusals', () => {
  it('rejects a job GitHub does not have as not found', async () => {
    const github = new FakeGithubActions().answerWith({
      route: 'job',
      status: 404,
    });

    await expect(github.logs().read(query)).rejects.toBeInstanceOf(
      CheckJobNotFoundError,
    );
  });

  it.each(['job', 'run', 'log'] as const)(
    'rejects a 403 on the %s as the App lacking the permission',
    async (route) => {
      const github = new FakeGithubActions().answerWith({ route, status: 403 });

      await expect(github.logs().read(query)).rejects.toBeInstanceOf(
        CheckJobLogsForbiddenError,
      );
    },
  );

  it('lets any other failure through unchanged', async () => {
    const github = new FakeGithubActions().answerWith({
      route: 'job',
      status: 500,
    });

    await expect(github.logs().read(query)).rejects.toMatchObject({
      status: 500,
    });
  });
});

describe('GithubCheckJobLogs job without a failing step', () => {
  it('reports how the job ended when no step failed', async () => {
    const github = new FakeGithubActions();
    github.job = {
      ...failedJob,
      conclusion: 'cancelled',
      steps: failedJob.steps.map((step) => ({
        ...step,
        conclusion: 'cancelled',
      })),
    };

    const report = await github.logs().read(query);

    expect(report).toMatchObject({
      conclusion: 'cancelled',
      failingStep: null,
    });
  });

  it('reports no conclusion for a job GitHub has not finished', async () => {
    const github = new FakeGithubActions();
    github.job = { ...failedJob, conclusion: null };

    const report = await github.logs().read(query);

    expect(report.conclusion).toBeNull();
  });
});

describe('GithubCheckJobLogs rate limiting', () => {
  it.each([
    { status: 403, headers: { 'x-ratelimit-remaining': '0' } },
    { status: 403, headers: { 'retry-after': '60' } },
    { status: 429, headers: {} },
  ])(
    'rejects a $status carrying $headers as GitHub limiting the App, not as a missing permission',
    async ({ status, headers }) => {
      const github = new FakeGithubActions().answerWith({
        route: 'job',
        status,
        headers,
      });

      await expect(github.logs().read(query)).rejects.toBeInstanceOf(
        CheckJobLogsRateLimitedError,
      );
    },
  );

  it('rejects a 403 with rate-limit headers on the log as rate limiting too', async () => {
    const github = new FakeGithubActions().answerWith({
      route: 'log',
      status: 403,
      headers: { 'x-ratelimit-remaining': '0' },
    });

    await expect(github.logs().read(query)).rejects.toBeInstanceOf(
      CheckJobLogsRateLimitedError,
    );
  });

  it('keeps a 403 with rate limit left a missing permission', async () => {
    const github = new FakeGithubActions().answerWith({
      route: 'job',
      status: 403,
      headers: { 'x-ratelimit-remaining': '4999' },
    });

    await expect(github.logs().read(query)).rejects.toBeInstanceOf(
      CheckJobLogsForbiddenError,
    );
  });
});
