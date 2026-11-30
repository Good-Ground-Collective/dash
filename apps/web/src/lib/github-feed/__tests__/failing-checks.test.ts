import { describe, expect, it } from 'vitest';
import { FailingChecks } from '#lib/github-feed/failing-checks.ts';
import { CiSamples } from './support/ci-samples.ts';
import { SampleFeed } from './support/sample-feed.ts';

describe('FailingChecks.forPull', () => {
  it('opens every named failing check of the pull request, on its branch', () => {
    const set = FailingChecks.forPull(
      CiSamples.failingPull({ headRef: 'feature/heartbeats' }),
    );

    expect(set.checks.map((check) => check.name)).toEqual(['test', 'review']);
    expect(set.checks[0]).toMatchObject({
      repository: 'acme-labs/api',
      branch: 'feature/heartbeats',
      href: 'https://github.com/acme-labs/api/runs/1',
    });
    expect(set.checks[1]?.href).toBe(
      'https://github.com/acme-labs/api/pull/141/checks',
    );
    expect(set.repoPanel).toBeNull();
  });

  it('opens one stand-in check saying GitHub named none, when the pull request carries an empty list', () => {
    const set = FailingChecks.forPull(
      CiSamples.failingPull({ failingChecks: [] }),
    );

    expect(set.checks).toHaveLength(1);
    expect(set.checks[0]).toMatchObject({
      name: 'Failing checks',
      jobId: null,
      href: 'https://github.com/acme-labs/api/pull/141/checks',
    });
    expect(set.checks[0]?.description).toMatch(/^GitHub did not name/u);
  });

  it('opens one stand-in check saying the feed has no per-check detail, for a pull request that carries no list', () => {
    const set = FailingChecks.forPull(SampleFeed.pull());

    expect(set.checks).toHaveLength(1);
    expect(set.checks[0]?.description).toMatch(
      /^The feed does not include per-check detail/u,
    );
    expect(set.checks[0]?.href).toMatch(/\/checks$/u);
  });
});

describe('FailingChecks.forBranch', () => {
  const branch = CiSamples.branch('acme-labs/web', 'failing', [
    CiSamples.watchedFailing('Deploy to Staging'),
    SampleFeed.check({
      name: 'Deploy to Production',
      state: 'failure',
      watched: true,
      url: 'https://github.com/acme-labs/web/runs/9',
    }),
    SampleFeed.check({ name: 'lint', state: 'failure' }),
    SampleFeed.check({ name: 'build', state: 'success', watched: true }),
  ]);

  it('lists only the watched failures, with the repository’s panel as the full list', () => {
    const set = FailingChecks.forBranch(branch);

    expect(set.checks.map((check) => check.name)).toEqual([
      'Deploy to Staging',
      'Deploy to Production',
    ]);
    expect(set.repoPanel).toBe('repo:acme-labs/web');
  });

  it('links a check to its own page, else to the commit’s checks', () => {
    const [staging, production] = FailingChecks.forBranch(branch).checks;

    expect(staging?.href).toBe(
      'https://github.com/acme-labs/web/commit/def456/checks',
    );
    expect(production?.href).toBe('https://github.com/acme-labs/web/runs/9');
  });
});
