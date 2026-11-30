import { TrackerRateLimitedError } from '@dash/integrations-core';
import { afterEach, describe, expect, it } from 'vitest';

import {
  epicStandalone,
  missingKey,
  roadmap,
  TrackerJira,
} from '#src/__tests__/support/tracker-jira.ts';
import { JiraAccessRefusedError, JiraRequestFailedError } from '#src/errors.ts';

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
        title: 'Faster onboarding',
        state: 'open',
        priority: 'P1',
        dueDate: '2026-12-31',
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
        priority: null,
        dueDate: null,
        lastActivityAt: '2026-11-20T10:30:00.000Z',
        epicId: '10010',
        position: 0,
        assignees: ['Ada Example'],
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
      'updated',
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

describe('JiraTaskTracker followed keys Jira cannot find', () => {
  it('skips a missing key, records it and still reads the rest', async () => {
    jira = await TrackerJira.start(roadmap);
    const tracker = jira.tracker(['IDEA-1', missingKey]);

    const snapshot = await tracker.read();

    expect(snapshot.initiatives.map(({ title }) => title)).toEqual([
      'Faster onboarding',
    ]);
    expect(snapshot.epics).toHaveLength(2);
    expect(snapshot.tickets).toHaveLength(3);
    expect(tracker.droppedKeys).toEqual([missingKey]);
    expect(jira.jira.jqls().slice(0, 2)).toEqual([
      `key in (IDEA-1, ${missingKey}) ORDER BY key ASC`,
      'key in (IDEA-1) ORDER BY key ASC',
    ]);
  });

  it('does not touch the other batches when one batch has a missing key', async () => {
    const epics = TrackerJira.epics(60);
    jira = await TrackerJira.start(epics);
    const tracker = jira.tracker([missingKey, ...epics.map(({ key }) => key)]);

    const snapshot = await tracker.read();

    expect(snapshot.epics).toHaveLength(60);
    expect(tracker.droppedKeys).toEqual([missingKey]);
  });

  it('reads nothing and calls nothing more when every followed key is missing', async () => {
    jira = await TrackerJira.start(roadmap);
    const tracker = jira.tracker([missingKey]);

    const snapshot = await tracker.read();

    expect(snapshot.epics).toEqual([]);
    expect(tracker.droppedKeys).toEqual([missingKey]);
    expect(jira.jira.requests).toHaveLength(1);
  });

  it('still fails on a 400 that names no key, and carries Jira errorMessages', async () => {
    jira = await TrackerJira.start(roadmap);
    jira.jira.reply = {
      status: 400,
      body: JSON.stringify({ errorMessages: ['Error in the JQL Query'] }),
    };

    await expect(jira.tracker(['IDEA-1']).read()).rejects.toMatchObject({
      name: JiraRequestFailedError.name,
      status: 400,
      messages: ['Error in the JQL Query'],
    });
  });

  it('still fails on a 400 whose body is not readable', async () => {
    jira = await TrackerJira.start(roadmap);
    jira.jira.reply = { status: 400, body: '<html>bad</html>' };

    await expect(jira.tracker(['IDEA-1']).read()).rejects.toMatchObject({
      name: JiraRequestFailedError.name,
      status: 400,
      messages: [],
    });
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
