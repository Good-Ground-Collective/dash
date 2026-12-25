import {
  TrackerAccountUnsupportedError,
  TrackerProjectUnreadableError,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { FakeGithubGraphql } from '#src/__tests__/support/fake-github-graphql.ts';
import { appConfig } from '#src/__tests__/support/fake-github.ts';
import { GithubProjectFields } from '#src/services/github-project-fields/github-project-fields.ts';

const rateLimit = {
  cost: 1,
  remaining: 4_000,
  resetAt: '2099-01-01T00:00:00Z',
};

const recordedFields = [
  { id: 'PVTF_title', name: 'Title', dataType: 'TITLE' },
  {
    id: 'PVTSSF_priority',
    name: 'Priority',
    dataType: 'SINGLE_SELECT',
    options: [{ name: 'P1 - Now' }, { name: 'P2 - Soon' }],
  },
  { id: 'PVTF_target', name: 'Target date', dataType: 'DATE' },
  { id: 'PVTF_estimate', name: 'Estimate', dataType: 'NUMBER' },
  { id: 'PVTIF_sprint', name: 'Sprint', dataType: 'ITERATION' },
];

class RecordedProjects {
  static serving(
    overrides: { remaining?: number; missing?: string } = {},
  ): FakeGithubGraphql {
    return new FakeGithubGraphql().on({
      operation: 'DashProjectFields',
      reply: ({ variables }) => ({
        data: {
          rateLimit: {
            ...rateLimit,
            remaining: overrides.remaining ?? rateLimit.remaining,
          },
          node:
            variables['projectId'] === overrides.missing
              ? null
              : { fields: { nodes: recordedFields } },
        },
      }),
    });
  }

  static reader(github: FakeGithubGraphql): GithubProjectFields {
    return new GithubProjectFields({
      appId: appConfig.appId,
      privateKey: appConfig.privateKey,
      request: github.request(),
    });
  }
}

const organization = {
  installationId: '42',
  account: { kind: 'organization' },
} as const;

const mappable = [
  {
    id: 'PVTSSF_priority',
    name: 'Priority',
    kind: 'choice',
    options: ['P1 - Now', 'P2 - Soon'],
  },
  { id: 'PVTF_target', name: 'Target date', kind: 'date', options: [] },
];

describe('GithubProjectFields', () => {
  it('lists each Project’s single-select and date fields with the installation token', async () => {
    const github = RecordedProjects.serving();

    const fields = await RecordedProjects.reader(github).listCustomFields({
      ...organization,
      projectsToken: 'ghp_unused',
      projectIds: ['PVT_1', 'PVT_2'],
    });

    expect(fields).toEqual([mappable, mappable]);
    expect(
      github.calls.map(({ authorization, variables }) => [
        authorization,
        variables['projectId'],
      ]),
    ).toEqual([
      ['token ghs_installation', 'PVT_1'],
      ['token ghs_installation', 'PVT_2'],
    ]);
  });

  it('reads a personal account’s Projects with its Projects token', async () => {
    const github = RecordedProjects.serving();

    await RecordedProjects.reader(github).listCustomFields({
      installationId: '42',
      account: { kind: 'user' },
      projectsToken: 'ghp_fake_projects_token',
      projectIds: ['PVT_1'],
    });

    expect(github.tokenRequests).toEqual([]);
    expect(github.calls.map(({ authorization }) => authorization)).toEqual([
      'token ghp_fake_projects_token',
    ]);
  });

  it('refuses a personal account without a Projects token', async () => {
    const reader = RecordedProjects.reader(RecordedProjects.serving());

    await expect(
      reader.listCustomFields({
        installationId: '42',
        account: { kind: 'user' },
        projectIds: ['PVT_1'],
      }),
    ).rejects.toBeInstanceOf(TrackerAccountUnsupportedError);
  });
});

describe('GithubProjectFields failures', () => {
  it('fails the whole read when one Project can’t be read', async () => {
    const reader = RecordedProjects.reader(
      RecordedProjects.serving({ missing: 'PVT_2' }),
    );

    await expect(
      reader.listCustomFields({
        ...organization,
        projectIds: ['PVT_1', 'PVT_2'],
      }),
    ).rejects.toBeInstanceOf(TrackerProjectUnreadableError);
  });

  it.each(['NOT_FOUND', 'FORBIDDEN'])(
    'reports a Project GitHub answers with %s as unreadable',
    async (type) => {
      const github = new FakeGithubGraphql().on({
        operation: 'DashProjectFields',
        reply: () => ({
          data: { rateLimit, node: null },
          errors: [{ type, message: 'Could not resolve to a node' }],
        }),
      });

      await expect(
        RecordedProjects.reader(github).listCustomFields({
          ...organization,
          projectIds: ['PVT_1'],
        }),
      ).rejects.toBeInstanceOf(TrackerProjectUnreadableError);
    },
  );

  it('stops before the next Project once the hour is nearly spent', async () => {
    const github = RecordedProjects.serving({ remaining: 10 });

    await expect(
      RecordedProjects.reader(github).listCustomFields({
        ...organization,
        projectIds: ['PVT_1', 'PVT_2'],
      }),
    ).rejects.toBeInstanceOf(TrackerRateLimitedError);
    expect(github.calls).toHaveLength(1);
  });
});
