import type { TrackerOwnerFields } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import {
  InMemoryGithubProjectFollowRepository,
  launchProject,
} from '#src/connections/__tests__/support/github-project-follow-support.ts';
import {
  FakeTaskTracker,
  ObjectivesFixtures,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { GithubConnectionTracker } from '#src/objectives/services/connection-tracker/github-connection-tracker.ts';

const target = ObjectivesFixtures.target();

class Subject {
  readonly tracker = new FakeTaskTracker();
  readonly follows = new InMemoryGithubProjectFollowRepository();
  readonly opened: string[] = [];
  mapped: Record<string, TrackerOwnerFields> = {};
  readonly connection = new GithubConnectionTracker({
    tracker: this.tracker,
    projectsTokens: {
      open: async ({ connectionId }) => {
        this.opened.push(connectionId);
        return 'ghp_token';
      },
    },
    projectFollows: this.follows,
    fieldMappings: { githubFieldsOf: async () => this.mapped },
  });
}

describe('GithubConnectionTracker', () => {
  it('reads the Projects the connection follows', async () => {
    const subject = new Subject();
    await subject.follows.follow({
      connectionId: target.connectionId,
      project: launchProject,
    });

    const snapshot = await subject.connection.read(target);

    expect(subject.tracker.queries).toEqual([
      {
        installationId: '42',
        account: { login: 'acme', kind: 'organization' },
        projectIds: [launchProject.id],
      },
    ]);
    expect(snapshot).toBe(subject.tracker.snapshot);
  });

  it('asks for the fields mapped for each login', async () => {
    const subject = new Subject();
    subject.mapped = { acme: { priorityField: 'Priority' } };
    await subject.follows.follow({
      connectionId: target.connectionId,
      project: launchProject,
    });

    await subject.connection.read(target);

    expect(subject.tracker.queries[0]?.fieldMapping).toEqual({
      acme: { priorityField: 'Priority' },
    });
  });

  it('reads nothing when the connection follows none, without a token or a call to GitHub', async () => {
    const subject = new Subject();

    const snapshot = await subject.connection.read({
      ...target,
      account: { login: 'ada', kind: 'user' },
    });

    expect(snapshot).toEqual({
      initiatives: [],
      epics: [],
      tickets: [],
      activity: [],
      truncated: false,
    });
    expect(subject.opened).toEqual([]);
    expect(subject.tracker.queries).toEqual([]);
  });
});
