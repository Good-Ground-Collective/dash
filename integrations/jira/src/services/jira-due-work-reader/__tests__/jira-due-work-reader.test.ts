import { TrackerRateLimitedError } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  dueWorkCredentials,
  DueWorkJira,
} from '#src/__tests__/support/due-work-jira.ts';
import { HttpJiraDueWorkReader } from '#src/services/jira-due-work-reader/jira-due-work-reader.ts';

const sentSearchSchema = z.object({ jql: z.string(), maxResults: z.number() });

describe('HttpJiraDueWorkReader', () => {
  it('asks for the assigned, open issues due by the end of the week, capped at 50', async () => {
    const fetcher = DueWorkJira.answering({ issues: [], isLast: true });

    await new HttpJiraDueWorkReader({ fetch: fetcher }).read(
      dueWorkCredentials,
    );

    const [url, init] = fetcher.mock.calls[0] ?? [];
    const sent = sentSearchSchema.parse(JSON.parse(String(init?.body)));
    expect(String(url)).toBe(
      'https://example.atlassian.net/rest/api/3/search/jql',
    );
    expect(sent.jql).toContain(
      'assignee = currentUser() AND statusCategory != Done AND duedate <= endOfWeek()',
    );
    expect(sent.maxResults).toBe(50);
  });

  it('answers each issue with its key, title, due date and link to Jira', async () => {
    const fetcher = DueWorkJira.answering({
      issues: [
        DueWorkJira.issue({ id: 1, key: 'DL-10', dueDate: '2026-11-27' }),
        DueWorkJira.issue({ id: 2, key: 'DL-11', dueDate: '2026-12-03' }),
      ],
      isLast: true,
    });

    const work = await new HttpJiraDueWorkReader({ fetch: fetcher }).read(
      dueWorkCredentials,
    );

    expect(work).toEqual({
      items: [
        {
          key: 'DL-10',
          title: 'Synthetic task DL-10',
          url: 'https://example.atlassian.net/browse/DL-10',
          dueDate: '2026-11-27',
        },
        {
          key: 'DL-11',
          title: 'Synthetic task DL-11',
          url: 'https://example.atlassian.net/browse/DL-11',
          dueDate: '2026-12-03',
        },
      ],
      truncated: false,
    });
  });
});

describe('HttpJiraDueWorkReader limits', () => {
  it('leaves out an issue that has no due date', async () => {
    const fetcher = DueWorkJira.answering({
      issues: [DueWorkJira.issue({ id: 1, key: 'DL-10', dueDate: null })],
      isLast: true,
    });

    const work = await new HttpJiraDueWorkReader({ fetch: fetcher }).read(
      dueWorkCredentials,
    );

    expect(work.items).toEqual([]);
  });

  it('reads one page and says so when Jira has more', async () => {
    const fetcher = DueWorkJira.answering({
      issues: [
        DueWorkJira.issue({ id: 1, key: 'DL-10', dueDate: '2026-11-27' }),
      ],
      nextPageToken: 'more',
      isLast: false,
    });

    const work = await new HttpJiraDueWorkReader({ fetch: fetcher }).read(
      dueWorkCredentials,
    );

    expect(work.truncated).toBe(true);
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('reports Jira’s rate limit with when it ends', async () => {
    const fetcher = DueWorkJira.answering(
      { issues: [] },
      { status: 429, headers: { 'retry-after': '90' } },
    );

    await expect(
      new HttpJiraDueWorkReader({ fetch: fetcher }).read(dueWorkCredentials),
    ).rejects.toBeInstanceOf(TrackerRateLimitedError);
  });
});
