import { describe, expect, it } from 'vitest';

import { FakeFollowedWorkTracker } from '#src/objectives/__tests__/support/jira-reconciling.ts';
import { ObjectivesFixtures } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectiveJiraCredentialsUnreadableError } from '#src/objectives/errors.ts';
import { JiraConnectionTracker } from '#src/objectives/services/connection-tracker/jira-connection-tracker.ts';

const credentials = {
  site: 'acme.atlassian.net',
  email: 'ada@example.com',
  token: 'synthetic-token',
};

const target = ObjectivesFixtures.target({
  provider: 'jira',
  installationId: null,
});

const fieldMapping = {
  bySpace: { NBND: { dueDateFieldId: 'customfield_1' } },
};

describe('JiraConnectionTracker', () => {
  it('reads what the connection follows with the credentials it holds', async () => {
    const followed = new FakeFollowedWorkTracker();
    const opened: string[] = [];
    const tracker = new JiraConnectionTracker({
      tracker: followed,
      vault: {
        open: async ({ connectionId }) => {
          opened.push(connectionId);
          return credentials;
        },
      },
      follows: { keysOf: async () => ['IDEA-1'] },
      fieldMappings: { jiraFieldsOf: async () => fieldMapping },
    });

    const snapshot = await tracker.read(target);

    expect(opened).toEqual([target.connectionId]);
    expect(followed.reads).toEqual([
      { ...credentials, followedKeys: ['IDEA-1'], fieldMapping },
    ]);
    expect(snapshot).toBe(followed.snapshot);
  });

  it('refuses a site whose stored token no longer opens, without reading Jira', async () => {
    const followed = new FakeFollowedWorkTracker();
    const tracker = new JiraConnectionTracker({
      tracker: followed,
      vault: { open: async () => null },
      follows: { keysOf: async () => ['IDEA-1'] },
      fieldMappings: { jiraFieldsOf: async () => fieldMapping },
    });

    await expect(tracker.read(target)).rejects.toThrow(
      ObjectiveJiraCredentialsUnreadableError,
    );
    expect(followed.reads).toEqual([]);
  });
});
