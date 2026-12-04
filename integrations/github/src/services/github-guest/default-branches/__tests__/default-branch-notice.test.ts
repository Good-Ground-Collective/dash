import { describe, expect, it } from 'vitest';

import {
  AcmeWidgetsDefaultBranches,
  organization,
} from '#src/services/github-guest/__tests__/support/acme-widgets-default-branches.ts';
import { defaultBranchRepositoryCap } from '#src/services/github-guest/default-branches/github-guest-default-branches.ts';

const { coversStorefront } = AcmeWidgetsDefaultBranches;
const repositoryList = `/orgs/${organization}/repos`;

describe('GithubGuestActivityFeed default branch notice', () => {
  it('says how many matched repositories the cap left unread', async () => {
    const acme = new AcmeWidgetsDefaultBranches(
      AcmeWidgetsDefaultBranches.named('storefront', 40),
    );

    const activity = await acme.read({ covers: coversStorefront });

    expect(activity.defaultBranchNotice).toBe(
      `Dash reads at most ${String(defaultBranchRepositoryCap)} repositories per sync for ${organization}; 10 more matched your watch rules.`,
    );
  });

  it('says when GitHub would not list the organization', async () => {
    const acme = new AcmeWidgetsDefaultBranches(
      AcmeWidgetsDefaultBranches.standings(),
    );
    acme.github.on({
      method: 'GET',
      path: repositoryList,
      reply: { status: 403, body: { message: 'Forbidden' } },
    });

    const activity = await acme.read({ covers: coversStorefront });

    expect(activity.defaultBranchNotice).toContain('would not list');
  });

  it('says nothing when every covered repository was read', async () => {
    const acme = new AcmeWidgetsDefaultBranches(
      AcmeWidgetsDefaultBranches.standings(),
    );

    const activity = await acme.read({ covers: coversStorefront });

    expect(activity.defaultBranchNotice).toBeNull();
  });
});
