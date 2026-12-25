import {
  ProjectsTokenRejectedError,
  TrackerAccessRefusedError,
  TrackerProjectUnreadableError,
  TrackerRateLimitedError,
  TrackerScopeNotFoundError,
} from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  adaId,
  graceId,
  linusId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import {
  dueDate,
  jiraSiteId,
  ServedFieldMapping,
} from '#src/objectives/exposures/field-mapping-routes/__tests__/support/served-field-mapping.ts';

let served: ServedFieldMapping;

beforeEach(async () => {
  served = new ServedFieldMapping();
  await served.served();
});

afterEach(async () => {
  await served.stop();
});

describe('GET /objectives/field-mapping/fields', () => {
  it('combines the fields of the followed Projects an organization owns', async () => {
    const response = await served.get({
      userId: adaId,
      query: { connectionId: served.connectionId, scopeNodeId: 'Acme' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      fields: [
        {
          id: 'Priority',
          name: 'Priority',
          kind: 'choice',
          options: ['P1', 'P2'],
        },
        { id: 'Ship date', name: 'Ship date', kind: 'date', options: [] },
      ],
    });
    expect(served.projectQueries).toEqual([
      {
        installationId: expect.any(String),
        account: { kind: 'organization' },
        projectIds: ['PVT_launch', 'PVT_archive'],
      },
    ]);
  });

  it('lists a Jira space’s fields with the site’s credentials', async () => {
    const response = await served.get({
      userId: adaId,
      query: { connectionId: jiraSiteId, scopeNodeId: 'NBND' },
    });

    expect(response.json()).toEqual({ fields: [dueDate] });
    expect(served.siteQueries).toMatchObject([{ spaceKey: 'NBND' }]);
  });

  it.each(['github', 'jira'])(
    'answers 404 for another person’s %s connection',
    async (provider) => {
      const response = await served.get({
        userId: graceId,
        query: {
          connectionId: provider === 'jira' ? jiraSiteId : served.connectionId,
          scopeNodeId: 'acme',
        },
      });

      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({
        code: 'FIELD_MAPPING_CONNECTION_NOT_FOUND',
      });
      expect(served.projectQueries).toEqual([]);
      expect(served.siteQueries).toEqual([]);
    },
  );
});

describe('GET /objectives/field-mapping/fields for a workspace member', () => {
  it('answers 404 for a Jira site another member added, without asking Atlassian', async () => {
    const harness = await served.served();
    harness.join({ userId: linusId });

    const response = await served.get({
      userId: linusId,
      query: { connectionId: jiraSiteId, scopeNodeId: 'NBND' },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      code: 'FIELD_MAPPING_CONNECTION_NOT_FOUND',
    });
    expect(served.siteQueries).toEqual([]);
  });
});

describe('GET /objectives/field-mapping/fields refusals', () => {
  it('answers 404 for a login that owns no followed Project', async () => {
    const response = await served.get({
      userId: adaId,
      query: { connectionId: served.connectionId, scopeNodeId: 'other' },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      code: 'FIELD_MAPPING_SCOPE_NOT_FOUND',
    });
  });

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
  ])('answers %i %s when the tracker fails', async (status, code, failure) => {
    served.failure = failure;

    const response = await served.get({
      userId: adaId,
      query: { connectionId: served.connectionId, scopeNodeId: 'acme' },
    });

    expect(response.statusCode).toBe(status);
    expect(response.json()).toMatchObject({ code });
    expect(response.body).not.toContain('secret detail');
  });

  it('asks a person to sign in', async () => {
    const response = await served.get({
      userId: null,
      query: { connectionId: jiraSiteId, scopeNodeId: 'NBND' },
    });

    expect(response.statusCode).toBe(401);
  });

  it.each([{ scopeNodeId: 'NBND' }, { connectionId: jiraSiteId }])(
    'refuses a request without both a connection and a scope: %o',
    async (query) => {
      const response = await served.get({ userId: adaId, query });

      expect(response.statusCode).toBe(400);
    },
  );
});

describe('GET /objectives/field-mapping/fields without a workspace', () => {
  it('answers 409 to a person who has left their active workspace', async () => {
    const harness = await served.served();
    harness.leave({ userId: adaId });

    const response = await served.get({
      userId: adaId,
      query: { connectionId: served.connectionId, scopeNodeId: 'acme' },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'NO_ACTIVE_WORKSPACE' });
    expect(served.projectQueries).toEqual([]);
  });
});

describe('GET /objectives/field-mapping/fields Jira refusals', () => {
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
  ])('answers %i %s when the Jira site refuses', async (status, code, fail) => {
    served.failure = fail;

    const response = await served.get({
      userId: adaId,
      query: { connectionId: jiraSiteId, scopeNodeId: 'NOPE' },
    });

    expect(response.statusCode).toBe(status);
    expect(response.json()).toMatchObject({ code });
    expect(response.body).not.toContain('secret detail');
    expect(response.json().message).not.toContain('Project');
  });
});

describe('GET /objectives/field-mapping/fields stored credentials', () => {
  const acme = () => ({
    userId: adaId,
    query: { connectionId: served.connectionId, scopeNodeId: 'acme' },
  });

  it('reads a personal account’s Projects with its Projects token', async () => {
    served = new ServedFieldMapping({
      accountKind: 'user',
      projectsToken: 'ghp_fake_projects_token',
    });
    await served.served();

    const response = await served.get(acme());

    expect(response.statusCode).toBe(200);
    expect(served.projectQueries).toMatchObject([
      {
        account: { kind: 'user' },
        projectsToken: 'ghp_fake_projects_token',
      },
    ]);
  });

  it('asks for a Projects token when a personal account has none', async () => {
    served = new ServedFieldMapping({ accountKind: 'user' });
    await served.served();

    const response = await served.get(acme());

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({
      code: 'FIELD_MAPPING_PROJECTS_TOKEN',
    });
  });

  it('answers 422 when the Jira site’s token no longer opens', async () => {
    served = new ServedFieldMapping({ siteCredentialsOpen: false });
    await served.served();

    const response = await served.get({
      userId: adaId,
      query: { connectionId: jiraSiteId, scopeNodeId: 'NBND' },
    });

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({
      code: 'JIRA_CREDENTIALS_UNREADABLE',
    });
    expect(served.siteQueries).toEqual([]);
  });
});
