/** A failed Actions job for CI interaction tests. */
export class GithubCiJobStub {
  /** A commit message of a subject line and several long paragraphs, as a squash merge leaves it. */
  static longCommitMessage(): string {
    const paragraph =
      'This deploy moves the staging release onto the new runner image, retries the smoke checks when the cache is cold, and keeps the previous artifact around for a day in case the rollout has to be undone by hand.';
    return [
      'Deploy the site',
      ...Array.from({ length: 6 }, () => paragraph),
    ].join('\n\n');
  }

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
        conclusion: 'failure',
        commitMessage: GithubCiJobStub.longCommitMessage(),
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
