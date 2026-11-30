import type { DueWorkItem } from '@dash/integrations-core';
import { beforeEach, describe, expect, it } from 'vitest';

import { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import { NeedsYouJiraDueAttention } from '#src/agents/services/needs-you-jira-due-attention/needs-you-jira-due-attention.ts';
import { syntheticIssue } from '#src/jira-due/__tests__/support/scripted-due-work-reader.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';

const ada = '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c0001';
const grace = '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c0002';
const site = '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c00c1';

let items: InMemoryNeedsYouItems;
let published: LiveEvent[];
let attention: NeedsYouJiraDueAttention;

/** Ada's reads of her one site. */
class AdaReads {
  static replace(
    issues: DueWorkItem[],
    resolveDueBefore: string | null = null,
  ) {
    return attention.replace({
      userId: ada,
      connectionId: site,
      issues,
      resolveDueBefore,
    });
  }

  static async openKeys(): Promise<string[]> {
    const open = await items.listOpen({ userId: ada });
    return open.flatMap((item) =>
      item.kind === 'jira_due_issue' ? [item.issue.key] : [],
    );
  }
}

beforeEach(() => {
  items = new InMemoryNeedsYouItems();
  const liveEvents = new InProcessLiveEvents();
  published = [];
  liveEvents.subscribe((event) => published.push(event));
  attention = new NeedsYouJiraDueAttention({ items, liveEvents });
});

describe('NeedsYouJiraDueAttention raising', () => {
  it('opens one item per issue for the owner and publishes needs-you.opened to that person only', async () => {
    await AdaReads.replace([syntheticIssue.overdue, syntheticIssue.thisWeek]);

    expect((await AdaReads.openKeys()).toSorted()).toEqual(['DL-10', 'DL-11']);
    expect(await items.listOpen({ userId: grace })).toEqual([]);
    expect(published).toMatchObject([
      {
        type: 'needs-you.opened',
        audience: { kind: 'person', userId: ada },
        data: {
          kind: 'jira_due_issue',
          issue: {
            key: 'DL-10',
            summary: 'Draft the synthetic report',
            url: 'https://example.atlassian.net/browse/DL-10',
            dueDate: '2026-11-27',
          },
        },
      },
      { type: 'needs-you.opened' },
    ]);
  });

  it('publishes nothing when a later read finds the same issues', async () => {
    await AdaReads.replace([syntheticIssue.overdue]);
    published.length = 0;

    await AdaReads.replace([syntheticIssue.overdue]);

    expect(published).toEqual([]);
  });

  it('announces an issue whose due date moved as opened again, with the same item id', async () => {
    await AdaReads.replace([syntheticIssue.thisWeek]);
    const [item] = await items.listOpen({ userId: ada });
    published.length = 0;

    await AdaReads.replace([
      { ...syntheticIssue.thisWeek, dueDate: '2026-11-30' },
    ]);

    expect(published).toMatchObject([
      {
        type: 'needs-you.opened',
        data: { id: item?.id, issue: { dueDate: '2026-11-30' } },
      },
    ]);
  });
});

describe('NeedsYouJiraDueAttention clearing', () => {
  it('resolves an issue the read no longer finds and publishes needs-you.resolved to the owner', async () => {
    await AdaReads.replace([syntheticIssue.overdue, syntheticIssue.thisWeek]);
    published.length = 0;

    await AdaReads.replace([syntheticIssue.thisWeek]);

    expect(await AdaReads.openKeys()).toEqual(['DL-11']);
    expect(published).toMatchObject([
      {
        type: 'needs-you.resolved',
        audience: { kind: 'person', userId: ada },
        data: {
          kind: 'jira_due_issue',
          issue: { key: 'DL-10' },
          resolvedAt: expect.any(String),
        },
      },
    ]);
  });

  it('clears only what is due before the last issue of a read the cap cut short', async () => {
    await AdaReads.replace([syntheticIssue.overdue, syntheticIssue.thisWeek]);

    await AdaReads.replace([], syntheticIssue.thisWeek.dueDate);

    expect(await AdaReads.openKeys()).toEqual(['DL-11']);
  });
});
