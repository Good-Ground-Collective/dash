import {
  ProjectsTokenRejectedError,
  TrackerAccessRefusedError,
  TrackerProjectUnreadableError,
  TrackerRateLimitedError,
  TrackerScopeNotFoundError,
} from '@dash/integrations-core';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  graceId,
  linusId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import {
  ConnectedFieldMapping,
  dueDate,
} from '#src/objectives/services/field-mapping-fields/__tests__/support/connected-field-mapping.ts';

let connected: ConnectedFieldMapping;

beforeEach(() => {
  connected = new ConnectedFieldMapping();
});

describe('TrackedFieldMappingFields', () => {
  it('combines the fields of the followed Projects an organization owns', async () => {
    const fields = await connected.list(await connected.githubScope('Acme'));

    expect(fields).toEqual([
      {
        id: 'Priority',
        name: 'Priority',
        kind: 'choice',
        options: ['P1', 'P2'],
      },
      { id: 'Ship date', name: 'Ship date', kind: 'date', options: [] },
    ]);
    expect(connected.projectQueries).toEqual([
      {
        installationId: expect.any(String),
        account: { kind: 'organization' },
        projectIds: ['PVT_launch', 'PVT_archive'],
      },
    ]);
  });

  it('lists a Jira space’s fields with the site’s credentials', async () => {
    const fields = await connected.list(connected.jiraScope('NBND'));

    expect(fields).toEqual([dueDate]);
    expect(connected.siteQueries).toMatchObject([{ spaceKey: 'NBND' }]);
  });

  it.each([graceId, linusId])(
    'finds no Jira site for %s, who did not add it, without asking Atlassian',
    async (userId) => {
      await expect(
        connected.list(connected.jiraScope('NBND', userId)),
      ).rejects.toMatchObject({ code: 'FIELD_MAPPING_CONNECTION_NOT_FOUND' });
      expect(connected.siteQueries).toEqual([]);
    },
  );

  it('finds no installation from another workspace', async () => {
    const scope = await connected.githubScope('acme', graceId);

    await expect(
      connected.list({ ...scope, workspaceId: randomUUID() }),
    ).rejects.toMatchObject({ code: 'FIELD_MAPPING_CONNECTION_NOT_FOUND' });
    expect(connected.projectQueries).toEqual([]);
  });

  it('finds no scope for a login that owns no followed Project', async () => {
    await expect(
      connected.list(await connected.githubScope('other')),
    ).rejects.toMatchObject({ code: 'FIELD_MAPPING_SCOPE_NOT_FOUND' });
  });
});

describe('TrackedFieldMappingFields refusals', () => {
  it.each([
    [502, 'FIELD_MAPPING_FIELDS_UNREADABLE', new Error('secret detail')],
    [
      429,
      'FIELD_MAPPING_RATE_LIMITED',
      new TrackerRateLimitedError({
        provider: 'github',
        resetAt: new Date('2099-01-01T00:00:00Z'),
      }),
    ],
    [
      422,
      'FIELD_MAPPING_PROJECTS_TOKEN',
      new ProjectsTokenRejectedError({ provider: 'github' }),
    ],
    [
      422,
      'FIELD_MAPPING_PROJECT_UNREADABLE',
      new TrackerProjectUnreadableError({
        provider: 'github',
        projectId: 'PVT_launch',
      }),
    ],
  ])('refuses with %i %s when GitHub fails', async (status, code, failure) => {
    const scope = await connected.githubScope('acme');
    connected.failure = failure;

    await expect(connected.list(scope)).rejects.toMatchObject({
      statusCode: status,
      code,
      message: expect.not.stringContaining('secret detail'),
    });
  });
});

describe('TrackedFieldMappingFields refusals from a Jira site', () => {
  it.each([
    [
      404,
      'FIELD_MAPPING_SCOPE_NOT_FOUND',
      new TrackerScopeNotFoundError({
        provider: 'jira',
        scope: 'NOPE',
        cause: new Error('secret detail'),
      }),
    ],
    [
      422,
      'FIELD_MAPPING_TRACKER_REFUSED',
      new TrackerAccessRefusedError({
        provider: 'jira',
        cause: new Error('secret detail'),
      }),
    ],
  ])(
    'refuses with %i %s when the Jira site refuses',
    async (status, code, failure) => {
      connected.failure = failure;

      await expect(
        connected.list(connected.jiraScope('NOPE')),
      ).rejects.toMatchObject({
        statusCode: status,
        code,
        message: expect.not.stringMatching(/secret detail|Project/u),
      });
    },
  );
});

describe('TrackedFieldMappingFields stored credentials', () => {
  it('reads a personal account’s Projects with its Projects token', async () => {
    connected = new ConnectedFieldMapping({
      accountKind: 'user',
      projectsToken: 'ghp_fake_projects_token',
    });

    await connected.list(await connected.githubScope('acme'));

    expect(connected.projectQueries).toMatchObject([
      {
        account: { kind: 'user' },
        projectsToken: 'ghp_fake_projects_token',
      },
    ]);
  });

  it('asks for a Projects token when a personal account has none', async () => {
    connected = new ConnectedFieldMapping({ accountKind: 'user' });

    await expect(
      connected.list(await connected.githubScope('acme')),
    ).rejects.toMatchObject({ code: 'FIELD_MAPPING_PROJECTS_TOKEN' });
  });

  it('refuses when the Jira site’s token no longer opens', async () => {
    connected = new ConnectedFieldMapping({ siteCredentialsOpen: false });

    await expect(
      connected.list(connected.jiraScope('NBND')),
    ).rejects.toMatchObject({
      statusCode: 422,
      code: 'JIRA_CREDENTIALS_UNREADABLE',
    });
    expect(connected.siteQueries).toEqual([]);
  });
});
