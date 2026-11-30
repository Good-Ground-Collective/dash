import type { TrackerQuery } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  FakeGithubGraphql,
  type GraphqlVariables,
} from '#src/__tests__/support/fake-github-graphql.ts';
import { ProjectNodes } from '#src/__tests__/support/project-nodes.ts';
import { TrackerGithub } from '#src/__tests__/support/tracker-github.ts';
import { TrackerNodes } from '#src/__tests__/support/tracker-nodes.ts';

const query: TrackerQuery = {
  installationId: '42',
  account: { login: 'acme', kind: 'organization' },
};

const knownProjectNumbers = new Set([1, 2, 99]);

class FollowedGithub {
  /** Acme, whose most recently updated Project is 1, and which also has Projects 2 and 99 that a lookup by id finds. */
  static organisation(): FakeGithubGraphql {
    return TrackerGithub.servingTickets({
      github: new FakeGithubGraphql()
        .on({
          operation: 'DashProjects',
          reply: () =>
            TrackerNodes.projects({
              nodes: [TrackerNodes.project({ number: 1 })],
            }),
        })
        .on({
          operation: 'DashProjectsById',
          reply: ({ variables }) =>
            ProjectNodes.byId({
              nodes: FollowedGithub.askedIds(variables).map((id) => {
                const number = Number(id.replace('PVT_', ''));
                return knownProjectNumbers.has(number)
                  ? TrackerNodes.project({ number })
                  : null;
              }),
            }),
        })
        .on({
          operation: 'DashProjectEpics',
          reply: () => TrackerNodes.epics({ nodes: [] }),
        }),
      items: () => [],
    });
  }

  private static askedIds(variables: GraphqlVariables): string[] {
    return z.array(z.string()).catch([]).parse(variables['ids']);
  }
}

describe('GithubTaskTracker followed Projects', () => {
  it('reads exactly the followed Projects, even one outside the most recently updated, in the order followed', async () => {
    const github = FollowedGithub.organisation();

    const snapshot = await github
      .tracker()
      .read({ ...query, projectIds: ['PVT_99', 'PVT_1'] });

    expect(snapshot.initiatives.map(({ externalId }) => externalId)).toEqual([
      'PVT_99',
      'PVT_1',
    ]);
    expect(github.callsTo('DashProjects')).toEqual([]);
    expect(github.callsTo('DashProjectsById')).toEqual([
      {
        operation: 'DashProjectsById',
        variables: { ids: ['PVT_99', 'PVT_1'] },
        authorization: 'token ghs_installation',
      },
    ]);
    expect(snapshot.truncated).toBe(false);
  });

  it('leaves out a followed Project that is gone instead of failing the read', async () => {
    const snapshot = await FollowedGithub.organisation()
      .tracker()
      .read({ ...query, projectIds: ['PVT_404', 'PVT_2'] });

    expect(snapshot.initiatives.map(({ externalId }) => externalId)).toEqual([
      'PVT_2',
    ]);
  });
});

describe('GithubTaskTracker followed Projects that answer oddly', () => {
  it('leaves out a followed id that answers an empty object', async () => {
    const github = FollowedGithub.organisation().on({
      operation: 'DashProjectsById',
      reply: () =>
        ProjectNodes.byId({ nodes: [{}, TrackerNodes.project({ number: 2 })] }),
    });

    const snapshot = await github
      .tracker()
      .read({ ...query, projectIds: ['PVT_X', 'PVT_2'] });

    expect(snapshot.initiatives.map(({ externalId }) => externalId)).toEqual([
      'PVT_2',
    ]);
  });

  it('rejects the read when a followed Project is malformed', async () => {
    const github = FollowedGithub.organisation().on({
      operation: 'DashProjectsById',
      reply: () =>
        ProjectNodes.byId({ nodes: [TrackerNodes.project({ number: 0 })] }),
    });

    await expect(
      github.tracker().read({ ...query, projectIds: ['PVT_1'] }),
    ).rejects.toThrow();
  });
});

describe('GithubTaskTracker Projects read without followed ids', () => {
  it('reads the most recently updated Projects when no ids are given', async () => {
    const github = FollowedGithub.organisation();

    const snapshot = await github.tracker().read(query);

    expect(snapshot.initiatives.map(({ externalId }) => externalId)).toEqual([
      'PVT_1',
    ]);
    expect(github.callsTo('DashProjectsById')).toEqual([]);
  });

  it('reads no Projects when the ids are empty, without asking GitHub for any', async () => {
    const github = FollowedGithub.organisation();

    const snapshot = await github.tracker().read({ ...query, projectIds: [] });

    expect(snapshot.initiatives).toEqual([]);
    expect(github.callsTo('DashProjectsById')).toEqual([]);
  });
});

describe('GithubTaskTracker followed Projects of a personal account', () => {
  it('looks them up with its token and reads their issues with the installation', async () => {
    const github = TrackerGithub.personal().on({
      operation: 'DashProjectsById',
      reply: () =>
        ProjectNodes.byId({ nodes: [TrackerNodes.project({ number: 1 })] }),
    });

    const snapshot = await github.tracker().read({
      installationId: '42',
      account: { login: 'ada', kind: 'user' },
      projectsToken: 'ghp_fake_projects_token',
      projectIds: ['PVT_1'],
    });

    expect(github.callsTo('DashUserProjects')).toEqual([]);
    expect(github.callsTo('DashProjectsById')[0]?.authorization).toBe(
      'token ghp_fake_projects_token',
    );
    expect(snapshot.initiatives.map(({ externalId }) => externalId)).toEqual([
      'PVT_1',
    ]);
    expect(snapshot.epics.map(({ externalId }) => externalId)).toEqual([
      'I_10',
      'I_20',
    ]);
  });
});
