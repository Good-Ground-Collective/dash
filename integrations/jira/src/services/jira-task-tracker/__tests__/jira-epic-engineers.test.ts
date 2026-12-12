import { afterEach, describe, expect, it } from 'vitest';

import type {
  FakeJiraField,
  FakeJiraIssue,
} from '#src/__tests__/support/fake-jira-contracts.ts';
import {
  epicSetup,
  ideaOnboarding,
  roadmap,
  TrackerJira,
} from '#src/__tests__/support/tracker-jira.ts';

let jira: TrackerJira;

afterEach(async () => {
  await jira.stop();
});

const fields: FakeJiraField[] = [
  { id: 'customfield_1', name: 'Engineer', custom: true },
  { id: 'customfield_2', name: 'Assigned Engineer', custom: true },
];

const ada = {
  accountId: 'a',
  displayName: 'Ada Example',
  avatarUrls: { '48x48': 'https://avatar.atlassian.test/ada/48' },
};
const grace = { accountId: 'g', displayName: 'Grace Example' };

const description = {
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Make it fast' }] },
  ],
};

class Roadmaps {
  static with(overrides: {
    idea?: Partial<FakeJiraIssue>;
    epic?: Partial<FakeJiraIssue>;
  }): FakeJiraIssue[] {
    return roadmap.map((issue) => {
      if (issue.key === ideaOnboarding.key) {
        return { ...issue, ...overrides.idea };
      }
      if (issue.key === epicSetup.key) {
        return { ...issue, ...overrides.epic };
      }
      return issue;
    });
  }
}

describe('JiraEpicEngineers own engineers', () => {
  it('reads each idea’s and epic’s description and its own engineer', async () => {
    jira = await TrackerJira.start(
      Roadmaps.with({
        idea: { description, customFields: { customfield_1: ada } },
        epic: {
          description,
          customFields: { customfield_2: [grace] },
        },
      }),
      fields,
    );

    const snapshot = await jira.tracker(['IDEA-1']).read();

    expect(snapshot.initiatives[0]).toMatchObject({
      description: 'Make it fast',
      engineer: {
        name: 'Ada Example',
        avatarUrl: 'https://avatar.atlassian.test/ada/48',
        source: 'jira-idea',
        inherited: false,
      },
    });
    expect(snapshot.epics[0]).toMatchObject({
      description: 'Make it fast',
      engineer: {
        name: 'Grace Example',
        avatarUrl: null,
        source: 'jira-epic',
        inherited: false,
      },
    });
  });
});

describe('JiraEpicEngineers inheritance', () => {
  it('gives an epic with no Assigned Engineer its followed idea’s Engineer, inherited', async () => {
    jira = await TrackerJira.start(
      Roadmaps.with({ idea: { customFields: { customfield_1: ada } } }),
      fields,
    );

    const snapshot = await jira.tracker(['IDEA-1']).read();

    expect(snapshot.epics.map(({ engineer }) => engineer)).toEqual([
      {
        name: 'Ada Example',
        avatarUrl: 'https://avatar.atlassian.test/ada/48',
        source: 'jira-idea',
        inherited: true,
      },
      expect.objectContaining({ inherited: true }),
    ]);
    expect(jira.jira.jqls()).toHaveLength(3);
  });

  it('reads the idea of a followed epic through its issue link with one more search', async () => {
    jira = await TrackerJira.start(
      Roadmaps.with({
        idea: { customFields: { customfield_1: [ada] } },
        epic: { links: [{ type: 'Polaris work item link', key: 'IDEA-1' }] },
      }),
      fields,
    );

    const snapshot = await jira.tracker(['DL-10']).read();

    expect(snapshot.initiatives).toEqual([]);
    expect(snapshot.epics[0]?.engineer).toMatchObject({
      name: 'Ada Example',
      source: 'jira-idea',
      inherited: true,
    });
    expect(jira.jira.jqls()).toEqual([
      'key in (DL-10) ORDER BY key ASC',
      'parent in (DL-10) ORDER BY Rank ASC',
      'key in (IDEA-1) ORDER BY key ASC',
    ]);
  });
});

describe('JiraEpicEngineers engineer values', () => {
  it('has no engineer for an empty field', async () => {
    jira = await TrackerJira.start(
      Roadmaps.with({ idea: { customFields: { customfield_1: [] } } }),
      fields,
    );

    const snapshot = await jira.tracker(['IDEA-1']).read();

    expect(snapshot.initiatives[0]?.engineer).toBeNull();
    expect(snapshot.epics[0]?.engineer).toBeNull();
  });

  it('reads the engineer without an avatar when the avatar address is not a URL', async () => {
    jira = await TrackerJira.start(
      Roadmaps.with({
        idea: {
          customFields: {
            customfield_1: {
              ...ada,
              avatarUrls: { '48x48': 'not a url' },
            },
          },
        },
      }),
      fields,
    );

    const snapshot = await jira.tracker(['IDEA-1']).read();

    expect(snapshot.initiatives[0]?.engineer).toEqual({
      name: 'Ada Example',
      avatarUrl: null,
      source: 'jira-idea',
      inherited: false,
    });
  });
});
