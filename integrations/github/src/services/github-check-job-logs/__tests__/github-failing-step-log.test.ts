import { describe, expect, it } from 'vitest';

import { FakeGithubActions } from '#src/__tests__/support/fake-github-actions.ts';
import { githubJobSchema } from '#src/contracts/github-check/github-job-response.ts';
import { GithubFailingStepLog } from '#src/services/github-check-job-logs/github-failing-step-log.ts';

const query = { installationId: '42', repository: 'acme/app', jobId: 11 };
const call = {
  headers: { authorization: 'token ghs_installation' },
  owner: 'acme',
  repo: 'app',
};

const stepLog = [
  '2026-11-26T10:00:05.0000000Z running tests',
  '2026-11-26T10:00:06.0000000Z ##[error]Process completed with exit code 1.',
].join('\n');

const wholeJobLog = [
  '2026-11-26T10:00:02.0000000Z installing',
  stepLog,
  '2026-11-26T10:00:09.0000000Z cleaning up',
].join('\n');

class Reading {
  static async tail(github: FakeGithubActions): Promise<string[] | null> {
    const job = githubJobSchema.parse(github.job);
    const failing = job.steps.find(({ number }) => number === 2);
    if (failing === undefined) {
      throw new Error('The sample job has a second step');
    }
    return new GithubFailingStepLog({ request: github.request() }).tail({
      call,
      query,
      job,
      failing,
    });
  }
}

describe('GithubFailingStepLog', () => {
  it('keeps the end of the step’s own log', async () => {
    const github = new FakeGithubActions();
    github.log = stepLog;

    await expect(Reading.tail(github)).resolves.toEqual([
      'running tests',
      '##[error]Process completed with exit code 1.',
    ]);
    expect(github.calls.map(({ path }) => path)).toEqual([
      '/repos/acme/app/actions/jobs/11/steps/2/logs',
    ]);
  });
});

describe('GithubFailingStepLog whole job log', () => {
  it.each([404, 410])(
    'cuts the step out of the whole job’s log when its own log is gone (%i)',
    async (status) => {
      const github = new FakeGithubActions().answerWith({
        route: 'log',
        status,
      });
      github.jobLog = wholeJobLog;

      await expect(Reading.tail(github)).resolves.toEqual([
        'running tests',
        '##[error]Process completed with exit code 1.',
      ]);
      expect(github.calls.at(-1)?.path).toBe(
        '/repos/acme/app/actions/jobs/11/logs',
      );
    },
  );

  it('reads a whole-job log that arrives as bytes', async () => {
    const github = new FakeGithubActions().answerWith({
      route: 'log',
      status: 404,
    });
    github.jobLog = new TextEncoder().encode(wholeJobLog).buffer;

    await expect(Reading.tail(github)).resolves.toContain('running tests');
  });

  it('has no tail when no line of the whole job’s log falls within the step', async () => {
    const github = new FakeGithubActions().answerWith({
      route: 'log',
      status: 404,
    });
    github.jobLog = '2026-11-26T10:00:30.0000000Z much later';

    await expect(Reading.tail(github)).resolves.toBeNull();
  });

  it.each(['started_at', 'completed_at'])(
    'does not request the whole job’s log when the step has no %s',
    async (field) => {
      const github = new FakeGithubActions().answerWith({
        route: 'log',
        status: 404,
      });
      github.jobLog = wholeJobLog;
      github.job = {
        ...github.job,
        steps: github.job.steps.map((step) =>
          step.number === 2 ? { ...step, [field]: null } : step,
        ),
      };

      await expect(Reading.tail(github)).resolves.toBeNull();
      expect(github.calls.map(({ path }) => path)).toEqual([
        '/repos/acme/app/actions/jobs/11/steps/2/logs',
      ]);
    },
  );
});

describe('GithubFailingStepLog without a log', () => {
  it('has no tail when GitHub keeps neither log', async () => {
    const github = new FakeGithubActions()
      .answerWith({ route: 'log', status: 404 })
      .answerWith({ route: 'jobLog', status: 410 });

    await expect(Reading.tail(github)).resolves.toBeNull();
  });

  it('rejects as GitHub refused when the whole job’s log is forbidden', async () => {
    const github = new FakeGithubActions()
      .answerWith({ route: 'log', status: 404 })
      .answerWith({ route: 'jobLog', status: 403 });

    await expect(Reading.tail(github)).rejects.toMatchObject({ status: 403 });
  });
});
