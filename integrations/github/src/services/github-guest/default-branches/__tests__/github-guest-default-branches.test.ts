import { activitySchema } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import {
  AcmeWidgetsDefaultBranches,
  organization,
} from '#src/services/github-guest/__tests__/support/acme-widgets-default-branches.ts';
import { defaultBranchRepositoryCap } from '#src/services/github-guest/default-branches/github-guest-default-branches.ts';

const { coversStorefront } = AcmeWidgetsDefaultBranches;
const repositoryList = `/orgs/${organization}/repos`;

describe('GithubGuestActivityFeed default branches which are read', () => {
  it('reads no default branch, and lists no repositories, when the person watches nothing', async () => {
    const acme = new AcmeWidgetsDefaultBranches(
      AcmeWidgetsDefaultBranches.standings(),
    );

    const activity = await acme.readUnwatched();

    expect(activity.defaultBranches).toEqual([]);
    expect(
      acme.github.callsTo({ method: 'GET', path: repositoryList }),
    ).toEqual([]);
    expect(acme.callsUnder('storefront')).toEqual([]);
  });

  it('reads the default branches a rule covers and no others', async () => {
    const acme = new AcmeWidgetsDefaultBranches(
      AcmeWidgetsDefaultBranches.standings(),
    );

    const activity = await acme.read({ covers: coversStorefront });

    expect(
      activity.defaultBranches.map(({ repositoryId }) => repositoryId),
    ).toEqual(['R_storefront', 'R_storefront-admin']);
    expect(acme.callsUnder('warehouse')).toEqual([]);
  });

  it('reads a repository the person watches by name, without listing the organization', async () => {
    const acme = new AcmeWidgetsDefaultBranches(
      AcmeWidgetsDefaultBranches.standings(),
    );

    const activity = await acme.read({
      watched: [`${organization}/warehouse`],
    });

    expect(
      activity.defaultBranches.map(({ repositoryId }) => repositoryId),
    ).toEqual(['R_warehouse']);
    expect(
      acme.github.callsTo({ method: 'GET', path: repositoryList }),
    ).toEqual([]);
  });

  it('leaves archived repositories unread', async () => {
    const acme = new AcmeWidgetsDefaultBranches([
      { name: 'storefront-old', archived: true },
    ]);

    const activity = await acme.read({ covers: coversStorefront });

    expect(activity.defaultBranches).toEqual([]);
    expect(acme.callsUnder('storefront-old')).toEqual([]);
  });
});

describe('GithubGuestActivityFeed default branch records', () => {
  it('answers as an installation does: the head, its state and the workflows that passed', async () => {
    const acme = new AcmeWidgetsDefaultBranches(
      AcmeWidgetsDefaultBranches.standings(),
    );

    const { viewerLogin: _viewer, ...activity } = await acme.read({
      covers: coversStorefront,
    });

    expect(() => activitySchema.parse(activity)).not.toThrow();
    expect(activity.defaultBranches[0]).toEqual({
      repositoryId: 'R_storefront',
      branch: 'main',
      headSha: AcmeWidgetsDefaultBranches.headOf('storefront'),
      state: 'failure',
      checksTruncated: false,
      passedWorkflows: ['deploy'],
    });
    expect(activity.defaultBranches[1]).toMatchObject({
      repositoryId: 'R_storefront-admin',
      state: 'success',
      passedWorkflows: ['ci'],
    });
  });

  it('lists every check of the head, and the latest failed run of each workflow with no pull request', async () => {
    const acme = new AcmeWidgetsDefaultBranches(
      AcmeWidgetsDefaultBranches.standings(),
    );

    const activity = await acme.read({ covers: coversStorefront });

    expect(
      activity.checks.map(({ subjectKind, subjectId, name, state }) => [
        subjectKind,
        subjectId,
        name,
        state,
      ]),
    ).toEqual([
      ['default_branch', 'R_storefront', 'build', 'failure'],
      ['default_branch', 'R_storefront', 'lint', 'success'],
      ['default_branch', 'R_storefront-admin', 'build', 'success'],
    ]);
    expect(activity.failedRuns).toMatchObject([
      {
        externalId: 'WFR_storefront_ci_41',
        repositoryId: 'R_storefront',
        pullRequestId: null,
        branch: 'main',
        conclusion: 'failure',
      },
    ]);
  });
});

describe('GithubGuestActivityFeed default branch checks', () => {
  it('offers no action that needs an installation on a default branch check', async () => {
    const acme = new AcmeWidgetsDefaultBranches(
      AcmeWidgetsDefaultBranches.standings(),
    );

    const { checks } = await acme.read({ covers: coversStorefront });

    expect(checks).not.toHaveLength(0);
    for (const check of checks) {
      expect(check).toMatchObject({ jobId: null, workflowRunId: null });
    }
  });

  it('never shows a head whose checks the token is refused as passing', async () => {
    const acme = new AcmeWidgetsDefaultBranches([
      { name: 'storefront', refusedChecks: true },
    ]);

    const activity = await acme.read({ covers: coversStorefront });

    expect(activity.defaultBranches).toMatchObject([
      { repositoryId: 'R_storefront', state: null },
    ]);
    expect(activity.checks).toEqual([]);
  });
});

describe('GithubGuestActivityFeed default branch cap', () => {
  it('reads no more repositories than the cap, failing and watched first, and says it cut some', async () => {
    const acme = new AcmeWidgetsDefaultBranches([
      ...AcmeWidgetsDefaultBranches.named('storefront', 40),
      { name: 'storefront-zeta' },
      { name: 'storefront-yankee' },
    ]);

    const activity = await acme.read({
      covers: coversStorefront,
      watched: [`${organization}/storefront-zeta`],
      failing: [`${organization}/storefront-yankee`],
    });

    const read = activity.defaultBranches.map(
      ({ repositoryId }) => repositoryId,
    );
    expect(read).toHaveLength(defaultBranchRepositoryCap);
    expect(read.slice(0, 2)).toEqual([
      'R_storefront-yankee',
      'R_storefront-zeta',
    ]);
    expect(activity.truncated).toBe(true);
  });

  it('reads the failing repository within the cap when it is the last of 31 watched by name', async () => {
    const acme = new AcmeWidgetsDefaultBranches(
      AcmeWidgetsDefaultBranches.named('storefront', 31),
    );
    const names = AcmeWidgetsDefaultBranches.named('storefront', 31).map(
      ({ name }) => `${organization}/${name}`,
    );

    const activity = await acme.read({
      watched: names,
      failing: [names[30] ?? ''],
    });

    const read = activity.defaultBranches.map(
      ({ repositoryId }) => repositoryId,
    );
    expect(read).toHaveLength(defaultBranchRepositoryCap);
    expect(read).toContain('R_storefront-30');
    expect(read).not.toContain('R_storefront-29');
  });

  it('does not say it cut any when every covered repository was read', async () => {
    const acme = new AcmeWidgetsDefaultBranches(
      AcmeWidgetsDefaultBranches.standings(),
    );

    expect((await acme.read({ covers: coversStorefront })).truncated).toBe(
      false,
    );
  });
});

describe('GithubGuestActivityFeed default branch failures and scope', () => {
  it('reads a failing rule-matched repository by name when GitHub refuses the organization list, so its failure is not lost', async () => {
    const acme = new AcmeWidgetsDefaultBranches(
      AcmeWidgetsDefaultBranches.standings(),
    );
    acme.github.on({
      method: 'GET',
      path: repositoryList,
      reply: { status: 403, body: { message: 'Forbidden' } },
    });

    const activity = await acme.read({
      covers: coversStorefront,
      failing: [`${organization}/storefront`],
    });

    expect(activity.truncated).toBe(true);
    expect(activity.repositories.map(({ externalId }) => externalId)).toEqual([
      'R_storefront',
    ]);
    expect(activity.defaultBranches).toMatchObject([
      { repositoryId: 'R_storefront', state: 'failure' },
    ]);
    expect(activity.failedRuns).toMatchObject([
      { externalId: 'WFR_storefront_ci_41' },
    ]);
  });

  it('reads a failing repository only while a watch still covers it', async () => {
    const acme = new AcmeWidgetsDefaultBranches(
      AcmeWidgetsDefaultBranches.standings(),
    );

    const activity = await acme.read({
      covers: coversStorefront,
      failing: [`${organization}/warehouse`],
    });

    expect(acme.callsUnder('warehouse')).toEqual([]);
    expect(activity.defaultBranches).toHaveLength(2);
  });
});

describe('GithubGuestActivityFeed default branch repositories that moved', () => {
  it('stores no repository and asks for no branch, check or run when the repository answers under another organization', async () => {
    const acme = new AcmeWidgetsDefaultBranches([
      { name: 'storefront', transferredTo: 'other-org/storefront' },
    ]);

    const activity = await acme.read({
      watched: [`${organization}/storefront`],
    });

    expect(activity.repositories).toEqual([]);
    expect(activity.defaultBranches).toEqual([]);
    expect(acme.callsUnder('storefront').map(({ path }) => path)).toEqual([
      `/repos/${organization}/storefront`,
    ]);
  });

  it('also leaves out a repository renamed to a name no watch covers', async () => {
    const acme = new AcmeWidgetsDefaultBranches([
      { name: 'storefront', transferredTo: `${organization}/emporium` },
    ]);

    const activity = await acme.read({
      watched: [`${organization}/storefront`],
    });

    expect(activity.repositories).toEqual([]);
    expect(acme.callsUnder('storefront')).toHaveLength(1);
  });

  it('reads a repository that answers with the same name in another case', async () => {
    const acme = new AcmeWidgetsDefaultBranches([
      { name: 'storefront', transferredTo: 'ACME-Widgets/storefront' },
    ]);

    const activity = await acme.read({
      watched: [`${organization}/storefront`],
    });

    expect(activity.repositories).toHaveLength(1);
  });
});

describe('GithubGuestActivityFeed organization repository list', () => {
  it('lists the organization a page at a time, and says so when the page cap cuts it', async () => {
    const acme = new AcmeWidgetsDefaultBranches(
      AcmeWidgetsDefaultBranches.named('warehouse', 650),
    );

    const activity = await acme.read({ covers: () => false });

    const pages = acme.github
      .callsTo({ method: 'GET', path: repositoryList })
      .map(({ query }) => query.get('page'));
    expect(pages).toEqual(['1', '2', '3', '4', '5']);
    expect(activity.truncated).toBe(true);
  });

  it('reads conditionally, so a second read of an unchanged organization costs no rate limit', async () => {
    const acme = new AcmeWidgetsDefaultBranches(
      AcmeWidgetsDefaultBranches.standings(),
    );

    await acme.read({ covers: coversStorefront });
    const callsBefore = acme.github.calls.length;
    const second = await acme.read({ covers: coversStorefront });

    const repeated = acme.github.calls
      .slice(callsBefore)
      .filter(
        ({ path }) =>
          path === repositoryList || path.startsWith(`/repos/${organization}/`),
      );
    expect(repeated).not.toHaveLength(0);
    expect(repeated.every(({ ifNoneMatch }) => ifNoneMatch !== null)).toBe(
      true,
    );
    expect(second.defaultBranches).toHaveLength(2);
  });

  it('says the read is partial when GitHub refuses the list', async () => {
    const acme = new AcmeWidgetsDefaultBranches(
      AcmeWidgetsDefaultBranches.standings(),
    );
    acme.github.on({
      method: 'GET',
      path: repositoryList,
      reply: { status: 403, body: { message: 'Forbidden' } },
    });

    const activity = await acme.read({ covers: coversStorefront });

    expect(activity.defaultBranches).toEqual([]);
    expect(activity.truncated).toBe(true);
  });
});
