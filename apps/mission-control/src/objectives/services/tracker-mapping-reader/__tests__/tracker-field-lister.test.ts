import type { MappableField } from '@dash/integrations-core';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  FieldMappingRateLimitedError,
  FieldMappingScopeNotFoundError,
} from '#src/objectives/errors.ts';
import {
  ConnectedFieldMapping,
  dueDate,
  jiraSiteId,
} from '#src/objectives/services/field-mapping-fields/__tests__/support/connected-field-mapping.ts';
import { ConnectedTrackerFieldLister } from '#src/objectives/services/tracker-mapping-reader/tracker-field-lister.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const severity: MappableField = {
  id: 'Severity',
  name: 'Severity',
  kind: 'choice',
  options: ['High'],
};

const asked = {
  workspaceId: 'w1',
  scope: { provider: 'github', key: 'github:acme', login: 'acme' },
  connectionIds: ['first', 'second'],
} as const;

class ListerUnderTest {
  /** Options over a tracker that fails each connection in `failures` and lists for the rest. */
  static failing(failures: Record<string, Error>) {
    return new ConnectedTrackerFieldLister({
      fields: {
        list: async ({ connectionId }) => {
          const failure = failures[connectionId];
          if (failure !== undefined) {
            throw failure;
          }
          return [severity];
        },
      },
    });
  }
}

describe('ConnectedTrackerFieldLister', () => {
  it('asks the next connection when one can’t list the scope', async () => {
    const lister = ListerUnderTest.failing({
      first: new FieldMappingScopeNotFoundError({ scope: 'acme' }),
    });

    expect(await lister.of(asked)).toEqual({
      fields: [severity],
      fieldsError: null,
    });
  });

  it('says why the tracker listed no field', async () => {
    const limited = new FieldMappingRateLimitedError({
      resetAt: new Date('2026-11-26T12:30:00.000Z'),
      cause: null,
    });

    expect(await ListerUnderTest.failing({ first: limited }).of(asked)).toEqual(
      {
        fields: [],
        fieldsError: limited.message,
      },
    );
  });

  it('passes on a failure that isn’t the tracker’s', async () => {
    const lister = ListerUnderTest.failing({
      first: new TypeError('broken'),
    });

    await expect(lister.of(asked)).rejects.toThrow('broken');
  });
});

describe('ConnectedTrackerFieldLister with stored credentials', () => {
  const space = {
    provider: 'jira',
    key: 'jira:example.atlassian.net/NBND',
    spaceKey: 'NBND',
    site: 'example.atlassian.net',
  } as const;

  async function listedIn(workspaceId: string) {
    const connected = new ConnectedFieldMapping();
    const lister = new ConnectedTrackerFieldLister({
      fields: await connected.trackedFields(),
    });
    const github = await lister.of({
      workspaceId,
      scope: asked.scope,
      connectionIds: [connected.connectionId],
    });
    const jira = await lister.of({
      workspaceId,
      scope: space,
      connectionIds: [jiraSiteId],
    });
    return { connected, github, jira };
  }

  it('lists for any member, whoever added the connection', async () => {
    const { github, jira } = await listedIn(foundingWorkspaceId);

    expect(github.fields.map(({ name }) => name)).toEqual([
      'Priority',
      'Ship date',
    ]);
    expect(jira).toEqual({ fields: [dueDate], fieldsError: null });
  });

  it('never uses a connection of another workspace', async () => {
    const { connected, github, jira } = await listedIn(randomUUID());

    expect([github, jira]).toEqual([
      { fields: [], fieldsError: null },
      { fields: [], fieldsError: null },
    ]);
    expect([connected.projectQueries, connected.siteQueries]).toEqual([[], []]);
  });
});
