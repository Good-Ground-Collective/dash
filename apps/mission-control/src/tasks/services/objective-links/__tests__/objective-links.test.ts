import { describe, expect, it } from 'vitest';

import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import type {
  ObjectiveLink,
  ObjectiveLinkReader,
} from '#src/objectives/repositories/objective-records/objective-link-reader.ts';
import { StoredObjectiveLinks } from '#src/tasks/services/objective-links/objective-links.ts';

const ada = '00000000-0000-4000-8000-0000000000e0';

/** Links the person's connections stored, by node id. */
class StoredLinks implements ObjectiveLinkReader {
  private readonly props: { stored: Record<string, ObjectiveLink> };

  constructor(props: { stored: Record<string, ObjectiveLink> }) {
    this.props = props;
  }

  async linkFor(props: {
    connectedBy: string;
    nodeId: string;
  }): Promise<ObjectiveLink | null> {
    return this.props.stored[props.nodeId] ?? null;
  }
}

describe('StoredObjectiveLinks', () => {
  const links = new StoredObjectiveLinks({
    objectives: new StoredLinks({
      stored: {
        github: {
          level: 'epic',
          provider: 'github',
          url: 'https://github.com/acme/app/issues/12',
        },
        jira: {
          level: 'epic',
          provider: 'jira',
          url: 'https://acme.atlassian.net/browse/APP-7',
        },
        project: {
          level: 'initiative',
          provider: 'github',
          url: 'https://github.com/orgs/acme/projects/2',
        },
      },
    }),
  });

  it('links a GitHub epic by its URL and names the repository of its issue', async () => {
    expect(
      await links.resolve({ ownerUserId: ada, objectiveId: 'github' }),
    ).toEqual({
      scopeKind: 'epic',
      scopeId: 'github',
      links: { epic: 'https://github.com/acme/app/issues/12' },
      repository: 'acme/app',
      provider: 'github',
    });
  });

  it('names no repository for a Jira epic or an initiative', async () => {
    expect(
      await links.resolve({ ownerUserId: ada, objectiveId: 'jira' }),
    ).toMatchObject({
      links: { epic: 'https://acme.atlassian.net/browse/APP-7' },
      repository: null,
      provider: 'jira',
    });
    expect(
      await links.resolve({ ownerUserId: ada, objectiveId: 'project' }),
    ).toMatchObject({
      scopeKind: 'initiative',
      links: { initiative: 'https://github.com/orgs/acme/projects/2' },
      repository: null,
    });
  });

  it('rejects an objective the person’s connections do not hold', async () => {
    await expect(
      links.resolve({ ownerUserId: ada, objectiveId: 'gone' }),
    ).rejects.toThrow(ObjectiveNotFoundError);
  });
});
