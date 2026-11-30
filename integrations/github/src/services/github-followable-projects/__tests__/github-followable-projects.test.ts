import { TrackerAccountUnsupportedError } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { appConfig } from '#src/__tests__/support/fake-github.ts';
import { FakeGithubGraphql } from '#src/__tests__/support/fake-github-graphql.ts';
import { ProjectNodes } from '#src/__tests__/support/project-nodes.ts';
import { TrackerNodes } from '#src/__tests__/support/tracker-nodes.ts';
import { GithubFollowableProjects } from '#src/services/github-followable-projects/github-followable-projects.ts';

const organization = { login: 'acme', kind: 'organization' } as const;
const person = { login: 'ada', kind: 'user' } as const;

class Listing {
  static on(github: FakeGithubGraphql): GithubFollowableProjects {
    return new GithubFollowableProjects({
      appId: appConfig.appId,
      privateKey: appConfig.privateKey,
      request: github.request(),
    });
  }
}

describe('GithubFollowableProjects for an organisation', () => {
  it('lists its Projects with the installation, owned by the organisation', async () => {
    const github = new FakeGithubGraphql().on({
      operation: 'DashOrganizationProjectChoices',
      reply: () =>
        ProjectNodes.choices({ owner: 'organization', numbers: [3, 2] }),
    });

    const page = await Listing.on(github).list({
      installationId: '42',
      account: organization,
    });

    expect(page).toEqual({
      projects: [
        { id: 'PVT_3', number: 3, title: 'Initiative 3', owner: 'acme' },
        { id: 'PVT_2', number: 2, title: 'Initiative 2', owner: 'acme' },
      ],
      nextCursor: null,
    });
    expect(github.callsTo('DashOrganizationProjectChoices')).toEqual([
      {
        operation: 'DashOrganizationProjectChoices',
        variables: { login: 'acme', first: 20, after: null },
        authorization: 'token ghs_installation',
      },
    ]);
  });

  it('answers the cursor of the next page and takes it back to reach older Projects', async () => {
    const github = new FakeGithubGraphql().on({
      operation: 'DashOrganizationProjectChoices',
      reply: ({ variables }) =>
        variables['after'] === null
          ? ProjectNodes.choices({
              owner: 'organization',
              numbers: [30],
              endCursor: 'cursor-1',
            })
          : ProjectNodes.choices({ owner: 'organization', numbers: [1] }),
    });
    const lister = Listing.on(github);

    const first = await lister.list({
      installationId: '42',
      account: organization,
    });
    const second = await lister.list({
      installationId: '42',
      account: organization,
      after: first.nextCursor ?? '',
    });

    expect(first.nextCursor).toBe('cursor-1');
    expect(second.projects.map(({ number }) => number)).toEqual([1]);
    expect(second.nextCursor).toBeNull();
    expect(
      github.callsTo('DashOrganizationProjectChoices')[1]?.variables,
    ).toEqual({ login: 'acme', first: 20, after: 'cursor-1' });
  });
});

describe('GithubFollowableProjects for an account that is gone', () => {
  it('lists nothing for an account GitHub no longer finds', async () => {
    const github = new FakeGithubGraphql().on({
      operation: 'DashOrganizationProjectChoices',
      reply: () => ({
        data: { rateLimit: TrackerNodes.rateLimit(), organization: null },
      }),
    });

    await expect(
      Listing.on(github).list({
        installationId: '42',
        account: organization,
      }),
    ).resolves.toEqual({ projects: [], nextCursor: null });
  });
});

describe('GithubFollowableProjects for a personal account', () => {
  it('lists its Projects with its token', async () => {
    const github = new FakeGithubGraphql().on({
      operation: 'DashUserProjectChoices',
      reply: () => ProjectNodes.choices({ owner: 'user', numbers: [1] }),
    });

    const page = await Listing.on(github).list({
      installationId: '42',
      account: person,
      projectsToken: 'ghp_fake_projects_token',
    });

    expect(page.projects).toEqual([
      { id: 'PVT_1', number: 1, title: 'Initiative 1', owner: 'ada' },
    ]);
    expect(github.callsTo('DashUserProjectChoices')[0]?.authorization).toBe(
      'token ghp_fake_projects_token',
    );
  });

  it('refuses it without a token before calling GitHub', async () => {
    const github = new FakeGithubGraphql();

    await expect(
      Listing.on(github).list({ installationId: '42', account: person }),
    ).rejects.toThrow(TrackerAccountUnsupportedError);
    expect(github.calls).toEqual([]);
  });
});
