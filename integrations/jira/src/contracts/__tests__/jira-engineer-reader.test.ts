import { afterEach, describe, expect, it } from 'vitest';

import { Roadmaps } from '#src/__tests__/support/roadmaps.ts';
import {
  adaUser,
  engineerFields,
  TrackerJira,
} from '#src/__tests__/support/tracker-jira.ts';

let jira: TrackerJira;

afterEach(async () => {
  await jira.stop();
});

const grace = { accountId: 'g', displayName: 'Grace Example' };

const description = {
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Make it fast' }] },
  ],
};

describe('JiraEngineerReader own engineers', () => {
  it('reads each idea’s and epic’s description and its own engineer', async () => {
    jira = await TrackerJira.start(
      Roadmaps.with({
        idea: { description, customFields: { customfield_1: adaUser } },
        epic: {
          description,
          customFields: { customfield_2: [grace] },
        },
      }),
      engineerFields,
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

describe('JiraEngineerReader engineer values', () => {
  it('has no engineer for an empty field', async () => {
    jira = await TrackerJira.start(
      Roadmaps.with({ idea: { customFields: { customfield_1: [] } } }),
      engineerFields,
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
              ...adaUser,
              avatarUrls: { '48x48': 'not a url' },
            },
          },
        },
      }),
      engineerFields,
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
