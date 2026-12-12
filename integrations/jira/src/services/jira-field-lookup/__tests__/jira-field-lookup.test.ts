import { TrackerRateLimitedError } from '@dash/integrations-core';
import { afterEach, describe, expect, it } from 'vitest';

import { roadmap, TrackerJira } from '#src/__tests__/support/tracker-jira.ts';
import {
  JiraAccessRefusedError,
  JiraResponseUnreadableError,
} from '#src/errors.ts';

let jira: TrackerJira;

afterEach(async () => {
  await jira.stop();
});

describe('HttpJiraFieldLookup names', () => {
  it('finds the idea and epic engineer fields by name', async () => {
    jira = await TrackerJira.start(roadmap, [
      { id: 'customfield_1', name: 'Engineer', custom: true },
      { id: 'customfield_2', name: 'Assigned Engineer', custom: true },
    ]);

    await expect(jira.fieldLookup().engineerFields()).resolves.toEqual({
      idea: 'customfield_1',
      epic: 'customfield_2',
    });
  });

  it.each([
    [
      'two fields share the name',
      [
        { id: 'customfield_1', name: 'Engineer', custom: true },
        { id: 'customfield_3', name: 'Engineer', custom: true },
      ],
    ],
    ['no field has the name', []],
    [
      'the field is not custom',
      [{ id: 'customfield_1', name: 'Engineer', custom: false }],
    ],
  ])('has no id when %s', async (_, listed) => {
    jira = await TrackerJira.start(roadmap, listed);

    await expect(jira.fieldLookup().engineerFields()).resolves.toEqual({
      idea: undefined,
      epic: undefined,
    });
  });

  it('matches names case-insensitively', async () => {
    jira = await TrackerJira.start(roadmap, [
      { id: 'customfield_1', name: 'engineer', custom: true },
    ]);

    await expect(jira.fieldLookup().engineerFields()).resolves.toMatchObject({
      idea: 'customfield_1',
    });
  });

  it('is asked once per read', async () => {
    jira = await TrackerJira.start(roadmap, [
      { id: 'customfield_1', name: 'Engineer', custom: true },
    ]);

    await jira.tracker(['IDEA-1']).read();

    expect(jira.jira.fieldRequests).toBe(1);
  });
});

describe('HttpJiraFieldLookup failures', () => {
  it.each([401, 403])('maps a %i to JiraAccessRefusedError', async (status) => {
    jira = await TrackerJira.start(roadmap);
    jira.jira.fieldReply = { status };

    await expect(jira.fieldLookup().engineerFields()).rejects.toMatchObject({
      name: JiraAccessRefusedError.name,
      status,
    });
  });

  it('maps a 429 to TrackerRateLimitedError', async () => {
    jira = await TrackerJira.start(roadmap);
    jira.jira.fieldReply = { status: 429 };

    await expect(jira.fieldLookup().engineerFields()).rejects.toBeInstanceOf(
      TrackerRateLimitedError,
    );
  });

  it('maps a body that is not JSON to JiraResponseUnreadableError', async () => {
    jira = await TrackerJira.start(roadmap);
    jira.jira.fieldReply = { status: 200, body: 'not json' };

    await expect(jira.fieldLookup().engineerFields()).rejects.toMatchObject({
      name: JiraResponseUnreadableError.name,
    });
  });
});
