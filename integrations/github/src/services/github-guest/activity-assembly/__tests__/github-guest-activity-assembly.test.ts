import type { ActivityRepository } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { GithubGuestActivityAssembly } from '#src/services/github-guest/activity-assembly/github-guest-activity-assembly.ts';

const gateway: ActivityRepository = {
  provider: 'github',
  externalId: '7001',
  url: 'https://github.com/acme-widgets/gateway',
  fullName: 'acme-widgets/gateway',
  defaultBranch: 'main',
  archived: false,
};

const search = { totalCount: 0, items: [] };

describe('GithubGuestActivityAssembly repositories', () => {
  it('keeps why a watched branch could not be read when the person also merged there', () => {
    const watched = { ...gateway, unreadableReason: 'SAML SSO not authorized' };

    const activity = GithubGuestActivityAssembly.assemble({
      viewerLogin: 'octo-person',
      searches: { review: search, authored: search, assigned: search },
      reviewPulls: [],
      authoredPulls: [],
      issues: { issues: [], repositories: [gateway] },
      branches: {
        repositories: [watched],
        branches: [],
        checks: [],
        runs: [],
        truncated: false,
        notice: null,
      },
      merged: { pullRequests: [], repositories: [gateway], truncated: false },
      releases: { releases: [], releaseReads: [], truncated: false },
    });

    expect(activity.repositories).toEqual([watched]);
  });
});
