import { TrackerRateLimitedError } from '@dash/integrations-core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  epicStandalone,
  roadmap,
  TrackerJira,
} from '#src/__tests__/support/tracker-jira.ts';
import { JiraAccessRefusedError } from '#src/errors.ts';

let jira: TrackerJira;

afterEach(async () => {
  vi.useRealTimers();
  await jira.stop();
});

describe('JiraTaskTracker followed ideas', () => {
  it('returns an idea as an initiative, its linked epics as epics and their children as tickets', async () => {
    jira = await TrackerJira.start(roadmap);

    const snapshot = await jira.tracker(['IDEA-1']).read();

    expect(snapshot.initiatives).toEqual([
      {
        provider: 'jira',
        externalId: 'IDEA-1',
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
        externalId: 'DL-10',
        priority: 'P2',
        initiativeIds: ['IDEA-1'],
        lastActivityAt: '2026-11-20T10:30:00.000Z',
      }),
      expect.objectContaining({
        externalId: 'DL-11',
        state: 'closed',
        priority: 'P3',
        initiativeIds: ['IDEA-1'],
      }),
    ]);
  });

  it('returns the children of the linked epics as tickets in rank order', async () => {
    jira = await TrackerJira.start(roadmap);

    const snapshot = await jira.tracker(['IDEA-1']).read();

    expect(snapshot.tickets).toEqual([
      {
        provider: 'jira',
        externalId: 'DL-20',
        url: 'https://example.atlassian.net/browse/DL-20',
        level: 'ticket',
        title: 'Setup wizard shell',
        state: 'closed',
        priority: null,
        dueDate: null,
        lastActivityAt: '2026-11-20T10:30:00.000Z',
        epicId: 'DL-10',
        position: 0,
        assignees: ['Ada Example'],
      },
      expect.objectContaining({
        externalId: 'DL-21',
        epicId: 'DL-10',
        position: 1,
        assignees: [],
      }),
      expect.objectContaining({ externalId: 'DL-22', epicId: 'DL-11' }),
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
        externalId: 'DL-12',
        priority: null,
        initiativeIds: [],
      }),
    ]);
    expect(snapshot.tickets).toEqual([
      expect.objectContaining({ externalId: 'DL-23', epicId: 'DL-12' }),
    ]);
  });

  it('lists an epic once when it is followed and also linked from a followed idea', async () => {
    jira = await TrackerJira.start(roadmap);

    const snapshot = await jira.tracker(['IDEA-1', 'DL-10']).read();

    expect(snapshot.epics.map(({ externalId }) => externalId)).toEqual([
      'DL-10',
      'DL-11',
    ]);
    expect(snapshot.epics[0]?.initiativeIds).toEqual(['IDEA-1']);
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

describe('JiraTaskTracker refusals', () => {
  it.each([401, 403])('maps a %i to JiraAccessRefusedError', async (status) => {
    jira = await TrackerJira.start(roadmap);
    jira.jira.refusal = { status };

    await expect(jira.tracker(['IDEA-1']).read()).rejects.toMatchObject({
      name: JiraAccessRefusedError.name,
      status,
    });
  });

  it('maps a 429 to TrackerRateLimitedError that carries Retry-After', async () => {
    jira = await TrackerJira.start(roadmap);
    jira.jira.refusal = { status: 429, headers: { 'retry-after': '120' } };
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-30T12:00:00Z'));

    const read = jira.tracker(['IDEA-1']).read();

    await expect(read).rejects.toBeInstanceOf(TrackerRateLimitedError);
    await expect(read).rejects.toMatchObject({
      provider: 'jira',
      resetAt: new Date('2026-11-30T12:02:00Z'),
    });
  });
});
