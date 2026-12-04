import { activitySchema } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import {
  AcmeWidgetsMerges,
  since,
} from '#src/services/github-guest/__tests__/support/acme-widgets-merges.ts';
import { apiRepo } from '#src/services/github-guest/__tests__/support/acme-widgets-github.ts';

describe('GithubGuestActivityFeed merged pull requests', () => {
  it('reads none, and searches for none, when the query has no since', async () => {
    const acme = new AcmeWidgetsMerges({ merged: [21] });

    const activity = await acme.read();

    expect(activity.mergedPullRequests).toEqual([]);
    expect(
      acme.github.calls.filter(({ query }) =>
        (query.get('q') ?? '').includes('is:merged'),
      ),
    ).toEqual([]);
  });

  it('searches the person’s merged pull requests in the organization since then', async () => {
    const acme = new AcmeWidgetsMerges({ merged: [21] });

    await acme.read({ since });

    const searches = acme.github.calls
      .map(({ query }) => query.get('q') ?? '')
      .filter((q) => q.includes('is:merged'));
    expect(searches).toEqual([
      'is:pr is:merged author:@me merged:>=2026-12-02T12:00:00Z archived:false org:acme-widgets',
    ]);
  });

  it('answers each as an installation does: merged, when it merged and who wrote it', async () => {
    const acme = new AcmeWidgetsMerges({ merged: [21, 22] });

    const { viewerLogin: _viewer, ...activity } = await acme.read({ since });

    expect(() => activitySchema.parse(activity)).not.toThrow();
    expect(activity.mergedPullRequests).toMatchObject([
      {
        externalId: 'PR_merged_21',
        repositoryId: 'R_storefront',
        author: 'ada-example',
        authorIsBot: false,
        state: 'merged',
        mergedAt: '2026-12-03T08:00:00Z',
        checks: null,
        closingIssues: [],
      },
      { externalId: 'PR_merged_22' },
    ]);
    expect(activity.repositories).toMatchObject([
      { externalId: 'R_storefront' },
    ]);
    expect(activity.authoredPullRequests).toEqual([]);
  });
});

describe('GithubGuestActivityFeed merged pull request reads', () => {
  it('spends no reads on checks, reviews or workflow runs of a merged pull request', async () => {
    const acme = new AcmeWidgetsMerges({ merged: [21] });

    await acme.read({ since });

    expect(
      acme.github.calls
        .map(({ path }) => path)
        .filter(
          (path) =>
            path.startsWith(`${apiRepo}/`) && !path.endsWith('/releases'),
        ),
    ).toEqual([`${apiRepo}/pulls/21`]);
  });

  it('says it was cut short when the search has more merges than it read', async () => {
    const acme = new AcmeWidgetsMerges({ merged: [21], mergedTotal: 45 });

    const activity = await acme.read({ since });

    expect(activity.truncated).toBe(true);
  });

  it('asks again only for what changed, so a repeat read costs no rate limit', async () => {
    const acme = new AcmeWidgetsMerges({ merged: [21] }).withReleases([]);
    await acme.read({ since });
    acme.github.calls.length = 0;

    const activity = await acme.read({ since });

    expect(activity.mergedPullRequests).toHaveLength(1);
    expect(acme.github.calls.length).toBeGreaterThan(0);
    expect(
      acme.github.calls.every(({ ifNoneMatch }) => ifNoneMatch !== null),
    ).toBe(true);
  });
});
