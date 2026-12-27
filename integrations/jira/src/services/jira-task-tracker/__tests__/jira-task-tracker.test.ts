import { TrackerRateLimitedError } from '@dash/integrations-core';
import { afterEach, describe, expect, it } from 'vitest';

import {
  epicStandalone,
  roadmap,
  TrackerJira,
  undatedUnprioritized,
} from '#src/__tests__/support/tracker-jira.ts';
import { jiraSearchFields } from '#src/contracts/jira-search-queries.ts';
import { JiraAccessRefusedError } from '#src/errors.ts';

let jira: TrackerJira;

afterEach(async () => {
  await jira.stop();
});

describe('JiraTaskTracker followed ideas', () => {
  it('returns an idea as an initiative, its linked epics as epics and their children as tickets', async () => {
    jira = await TrackerJira.start(roadmap);

    const snapshot = await jira.tracker(['IDEA-1']).read();

    expect(snapshot.initiatives).toEqual([
      {
        provider: 'jira',
        externalId: '10001',
        url: 'https://example.atlassian.net/browse/IDEA-1',
        level: 'initiative',
        description: null,
        engineer: null,
        title: 'Faster onboarding',
        state: 'open',
        statusName: 'In Progress',
        stage: 'doing',
        priority: 'P1',
        dueDate: '2026-12-31',
        scopeKey: 'jira:example.atlassian.net/IDEA',
        labels: [],
        projectStatus: null,
        sandbox: null,
        statusCategory: 'indeterminate',
        lastActivityAt: '2026-11-20T10:30:00.000Z',
      },
    ]);
    expect(snapshot.epics).toEqual([
      expect.objectContaining({
        externalId: '10010',
        priority: 'P2',
        initiativeIds: ['10001'],
        lastActivityAt: '2026-11-20T10:30:00.000Z',
      }),
      expect.objectContaining({
        externalId: '10011',
        state: 'closed',
        priority: 'P3',
        initiativeIds: ['10001'],
      }),
    ]);
  });
});

describe('JiraTaskTracker followed tickets', () => {
  it('returns the children of the linked epics as tickets in rank order', async () => {
    jira = await TrackerJira.start(roadmap);

    const snapshot = await jira.tracker(['IDEA-1']).read();

    expect(snapshot.tickets).toEqual([
      {
        provider: 'jira',
        externalId: '10020',
        url: 'https://example.atlassian.net/browse/DL-20',
        level: 'ticket',
        title: 'Setup wizard shell',
        state: 'closed',
        statusName: 'Done',
        stage: 'done',
        ...undatedUnprioritized,
        scopeKey: 'jira:example.atlassian.net/DL',
        labels: [],
        projectStatus: null,
        sandbox: null,
        statusCategory: 'done',
        lastActivityAt: '2026-11-20T10:30:00.000Z',
        epicId: '10010',
        position: 0,
        assignees: ['Ada Example'],
        blockedByIds: [],
      },
      expect.objectContaining({
        externalId: '10021',
        epicId: '10010',
        position: 1,
        assignees: [],
      }),
      expect.objectContaining({ externalId: '10022', epicId: '10011' }),
    ]);
  });
});

describe('JiraTaskTracker request shape', () => {
  it('reads with Basic auth and asks only for the fields Dash uses', async () => {
    jira = await TrackerJira.start(roadmap);

    await jira.tracker(['IDEA-1']).read();

    const expected = `Basic ${Buffer.from('reader@example.com:synthetic-token').toString('base64')}`;
    expect(
      jira.jira.requests.map(({ authorization }) => authorization),
    ).toEqual([expected, expected, expected]);
    expect(jira.jira.requests[0]?.body.fields).toEqual([
      'summary',
      'issuetype',
      'status',
      'assignee',
      'priority',
      'duedate',
      'parent',
      'project',
      'updated',
      'description',
      'issuelinks',
    ]);
  });

  it('asks for description, issue links and the engineer fields on idea and epic searches, and description and issue links on ticket searches', async () => {
    jira = await TrackerJira.start(roadmap, [
      { id: 'customfield_1', name: 'Engineer', custom: true },
      { id: 'customfield_2', name: 'Assigned Engineer', custom: true },
    ]);

    await jira.tracker(['IDEA-1']).read();

    const asked = jira.jira.requests.map(({ body }) => body.fields);
    expect(asked[0]).toEqual(
      expect.arrayContaining([
        'description',
        'issuelinks',
        'customfield_1',
        'customfield_2',
      ]),
    );
    expect(asked[1]).toEqual(asked[0]);
    expect(asked[2]).toEqual([
      ...jiraSearchFields,
      'description',
      'issuelinks',
    ]);
  });

  it('searches the followed keys, the epics an idea is implemented by, then their children', async () => {
    jira = await TrackerJira.start(roadmap);

    await jira.tracker(['IDEA-1']).read();

    expect(jira.jira.jqls()).toEqual([
      'key in (IDEA-1) ORDER BY key ASC',
      'issue in linkedIssues(IDEA-1, "is implemented by") ORDER BY key ASC',
      'parent in (DL-10, DL-11) ORDER BY Rank ASC',
    ]);
  });
});

describe('JiraTaskTracker followed epics', () => {
  it('returns a followed epic and its children under no initiative', async () => {
    jira = await TrackerJira.start(roadmap);

    const snapshot = await jira.tracker(['DL-12']).read();

    expect(snapshot.initiatives).toEqual([]);
    expect(snapshot.epics).toEqual([
      expect.objectContaining({
        externalId: '10012',
        priority: null,
        initiativeIds: [],
      }),
    ]);
    expect(snapshot.tickets).toEqual([
      expect.objectContaining({ externalId: '10023', epicId: '10012' }),
    ]);
  });

  it('lists an epic once when it is followed and also linked from a followed idea', async () => {
    jira = await TrackerJira.start(roadmap);

    const snapshot = await jira.tracker(['IDEA-1', 'DL-10']).read();

    expect(snapshot.epics.map(({ externalId }) => externalId)).toEqual([
      '10010',
      '10011',
    ]);
    expect(snapshot.epics[0]?.initiativeIds).toEqual(['10001']);
  });

  it('reads nothing, and calls nothing, when nothing is followed', async () => {
    jira = await TrackerJira.start(roadmap);

    const snapshot = await jira.tracker([]).read();

    expect(snapshot).toEqual({
      initiatives: [],
      epics: [],
      tickets: [],
      activity: [],
      truncated: false,
      droppedKeys: [],
    });
    expect(jira.jira.requests).toEqual([]);
  });
});

describe('JiraTaskTracker pagination', () => {
  it('follows pages to the end', async () => {
    jira = await TrackerJira.start([
      epicStandalone,
      ...TrackerJira.children({ count: 250, parent: 'DL-12' }),
    ]);

    const snapshot = await jira.tracker(['DL-12']).read();

    expect(snapshot.tickets).toHaveLength(250);
    expect(snapshot.tickets.at(-1)?.position).toBe(249);
    expect(snapshot.truncated).toBe(false);
    expect(jira.jira.requests.map(({ body }) => body.nextPageToken)).toEqual([
      undefined,
      undefined,
      '100',
      '200',
    ]);
  });

  it('stops at the page cap and marks the read truncated', async () => {
    jira = await TrackerJira.start([
      epicStandalone,
      ...TrackerJira.children({ count: 1100, parent: 'DL-12' }),
    ]);

    const snapshot = await jira.tracker(['DL-12']).read();

    expect(snapshot.tickets).toHaveLength(1000);
    expect(snapshot.truncated).toBe(true);
    expect(jira.jira.requests).toHaveLength(11);
  });
});

describe('JiraTaskTracker identity', () => {
  it('identifies records by Jira id, so a moved key keeps its externalId', async () => {
    const before = await TrackerJira.start([
      { id: '70001', key: 'OLD-1', summary: 'Moved epic', issueType: 'Epic' },
    ]);
    const snapshotBefore = await before.tracker(['OLD-1']).read();
    await before.stop();

    jira = await TrackerJira.start([
      { id: '70001', key: 'NEW-9', summary: 'Moved epic', issueType: 'Epic' },
    ]);
    const snapshotAfter = await jira.tracker(['NEW-9']).read();

    expect(snapshotBefore.epics[0]?.externalId).toBe('70001');
    expect(snapshotAfter.epics[0]?.externalId).toBe('70001');
    expect(snapshotBefore.epics[0]?.url).toBe(
      'https://example.atlassian.net/browse/OLD-1',
    );
    expect(snapshotAfter.epics[0]?.url).toBe(
      'https://example.atlassian.net/browse/NEW-9',
    );
  });

  it('never gives two issues the same externalId', async () => {
    jira = await TrackerJira.start(roadmap);

    const snapshot = await jira.tracker(['IDEA-1', 'DL-12']).read();

    const ids = [
      ...snapshot.initiatives,
      ...snapshot.epics,
      ...snapshot.tickets,
    ].map(({ externalId }) => externalId);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('JiraTaskTracker many followed keys', () => {
  it('batches followed keys, then reads every epic and its children', async () => {
    const epics = TrackerJira.epics(60);
    jira = await TrackerJira.start(epics);
    const keys = epics.map(({ key }) => key);

    const snapshot = await jira.tracker(keys).read();

    expect(snapshot.epics).toHaveLength(60);
    expect(jira.jira.jqls().map((jql) => jql.split(' (')[0])).toEqual([
      'key in',
      'key in',
      'parent in',
      'parent in',
    ]);
  });

  it('lists an issue followed twice once', async () => {
    const epics = TrackerJira.epics(60);
    jira = await TrackerJira.start(epics);
    const keys = [...epics.map(({ key }) => key), 'EP-1'];

    const snapshot = await jira.tracker(keys).read();

    expect(snapshot.epics).toHaveLength(60);
  });
});

describe('JiraTaskTracker refusals', () => {
  it.each([401, 403])('maps a %i to JiraAccessRefusedError', async (status) => {
    jira = await TrackerJira.start(roadmap);
    jira.jira.reply = { status };

    await expect(jira.tracker(['IDEA-1']).read()).rejects.toBeInstanceOf(
      JiraAccessRefusedError,
    );
  });

  it('maps a 429 to TrackerRateLimitedError', async () => {
    jira = await TrackerJira.start(roadmap);
    jira.jira.reply = { status: 429, headers: { 'retry-after': '120' } };

    await expect(jira.tracker(['IDEA-1']).read()).rejects.toBeInstanceOf(
      TrackerRateLimitedError,
    );
  });
});

describe('JiraTaskTracker space names', () => {
  it('names each space the read met after its Jira project', async () => {
    jira = await TrackerJira.start(
      roadmap.map((issue) => ({
        ...issue,
        projectName: issue.key.startsWith('IDEA-') ? 'Discovery' : 'Delivery',
      })),
    );

    const snapshot = await jira.tracker(['IDEA-1']).read();

    expect(snapshot.scopeNames).toEqual({
      'jira:example.atlassian.net/IDEA': 'Discovery',
      'jira:example.atlassian.net/DL': 'Delivery',
    });
  });

  it('leaves a space unnamed when Jira sends no project', async () => {
    jira = await TrackerJira.start(roadmap);

    const snapshot = await jira.tracker(['IDEA-1']).read();

    expect(snapshot.scopeNames).toEqual({});
  });
});
