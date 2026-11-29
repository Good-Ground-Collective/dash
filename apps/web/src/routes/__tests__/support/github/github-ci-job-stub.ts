/** A failed Actions job for CI interaction tests. */
export class GithubCiJobStub {
  static report() {
    return {
      status: 200,
      body: {
        jobName: 'Deploy to Staging',
        jobUrl: 'https://github.com/acme-labs/web/actions/runs/42/job/123',
        runNumber: 42,
        runUrl: 'https://github.com/acme-labs/web/actions/runs/42',
        branch: 'main',
        headSha: 'c0ffee2',
        commitMessage: 'Deploy the site',
        startedAt: '2026-11-28T12:00:00Z',
        steps: [
          {
            number: 1,
            name: 'Checkout',
            conclusion: 'success',
            durationSeconds: 3,
          },
          {
            number: 2,
            name: 'Deploy',
            conclusion: 'failure',
            durationSeconds: 8,
          },
        ],
        failingStep: {
          number: 2,
          name: 'Deploy',
          logTail: ['Deployment failed', 'secret ***', 'x'.repeat(500)],
        },
      },
    };
  }

  static failingChecks() {
    return [
      {
        name: 'build',
        kind: 'check_run',
        app: 'github-actions',
        jobId: 123,
        url: 'https://github.com/acme-labs/web/actions/runs/1284',
      },
      {
        name: 'codecov/patch',
        kind: 'status',
        app: null,
        jobId: null,
        url: null,
      },
    ];
  }
}
