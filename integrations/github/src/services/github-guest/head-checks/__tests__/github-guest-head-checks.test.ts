import { describe, expect, it } from 'vitest';

import {
  AcmeWidgetsDefaultBranches,
  type RepositoryStanding,
} from '#src/services/github-guest/__tests__/support/acme-widgets-default-branches.ts';

class Storefront {
  static read(more: Partial<RepositoryStanding>) {
    return new AcmeWidgetsDefaultBranches([
      { name: 'storefront', ...more },
    ]).read({ covers: AcmeWidgetsDefaultBranches.coversStorefront });
  }
}

describe('GithubGuestHeadChecks on a head whose checks are partly refused', () => {
  it.each([
    { refused: 'refusedCheckRuns' },
    { refused: 'refusedStatuses' },
  ] as const)(
    'gives no state when only the head’s $refused, though the checks that were read show',
    async ({ refused }) => {
      const activity = await Storefront.read({
        checkRuns: [{ name: 'build', conclusion: 'success' }],
        statuses: [{ context: 'ci/legacy', state: 'success' }],
        [refused]: true,
      });

      expect(activity.defaultBranches[0]).toMatchObject({ state: null });
      expect(activity.checks).not.toHaveLength(0);
    },
  );

  it('still fails the head when a check that was read fails and the rest was refused', async () => {
    const activity = await Storefront.read({
      refusedStatuses: true,
      checkRuns: [{ name: 'build', conclusion: 'failure' }],
    });

    expect(activity.defaultBranches[0]).toMatchObject({ state: 'failure' });
  });
});

describe('GithubGuestHeadChecks on a head with more checks than a page', () => {
  it('is not cut short by exactly one full page of check runs', async () => {
    const checkRuns = Array.from({ length: 100 }, (_, index) => ({
      name: `check-${String(index)}`,
      conclusion: 'success',
    }));

    const activity = await Storefront.read({ checkRuns });

    expect(activity.defaultBranches[0]).toMatchObject({
      state: 'success',
      checksTruncated: false,
    });
  });

  it('is cut short by 101 statuses, and fails on the combined failure the page does not show', async () => {
    const statuses = Array.from({ length: 100 }, (_, index) => ({
      context: `ci/${String(index)}`,
      state: 'success',
    }));

    const activity = await Storefront.read({
      statuses,
      statusesTotal: 101,
      combinedStatus: 'failure',
    });

    expect(activity.defaultBranches[0]).toMatchObject({
      state: 'failure',
      checksTruncated: true,
    });
    expect(activity.checks.every(({ state }) => state === 'success')).toBe(
      true,
    );
  });

  it('is cut short by more check runs than the page, with nothing failing in view', async () => {
    const activity = await Storefront.read({
      checkRuns: [{ name: 'build', conclusion: 'success' }],
      checkRunsTotal: 101,
    });

    expect(activity.defaultBranches[0]).toMatchObject({
      state: 'success',
      checksTruncated: true,
    });
  });
});

describe('GithubGuestHeadChecks check run conclusions', () => {
  it.each([
    ['failure', 'failure'],
    ['timed_out', 'failure'],
    ['cancelled', 'failure'],
    ['action_required', 'failure'],
    ['startup_failure', 'failure'],
    ['stale', 'neutral'],
    ['neutral', 'neutral'],
    ['some_future_conclusion', 'neutral'],
    ['success', 'success'],
    ['skipped', 'skipped'],
  ])('reads a %s check run as %s', async (conclusion, state) => {
    const activity = await Storefront.read({
      checkRuns: [{ name: 'build', conclusion }],
    });

    expect(activity.checks).toMatchObject([{ name: 'build', state }]);
  });
});
