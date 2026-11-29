import type {
  CheckJobLogs,
  CheckJobQuery,
  CheckJobReport,
} from '@dash/integrations-core';

/** A provider that answers every job with one failed build, or fails, and records each query. */
export class FakeCheckJobLogs implements CheckJobLogs {
  readonly queries: CheckJobQuery[] = [];
  report: CheckJobReport = FakeCheckJobLogs.failedBuild();
  failure: Error | null = null;

  async read(query: CheckJobQuery): Promise<CheckJobReport> {
    this.queries.push(query);
    if (this.failure !== null) {
      throw this.failure;
    }
    return this.report;
  }

  static failedBuild(): CheckJobReport {
    return {
      jobName: 'build',
      jobUrl: 'https://github.com/acme/app/actions/runs/9/job/11',
      runNumber: 41,
      runUrl: 'https://github.com/acme/app/actions/runs/9',
      branch: 'main',
      headSha: 'main-head',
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
      ],
      failingStep: {
        number: 2,
        name: 'Test',
        logTail: [
          'running tests',
          '##[error]Process completed with exit code 1.',
        ],
      },
    };
  }
}
