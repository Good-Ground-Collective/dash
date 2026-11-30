import { eq } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import type { DueJiraIssue } from '#src/agents/repositories/needs-you-items/needs-you-item-jira-issues.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import {
  JiraDueDatabase,
  jiraPeople,
  jiraSites,
} from '#src/jira-due/__tests__/support/jira-due-database.ts';

const databaseUrl = inject('databaseUrl');
let store: JiraDueDatabase | undefined;

const report: DueJiraIssue = {
  key: 'DL-10',
  summary: 'Draft the synthetic report',
  url: 'https://example.atlassian.net/browse/DL-10',
  dueDate: '2026-11-27',
};
const review: DueJiraIssue = {
  key: 'DL-11',
  summary: 'Review the synthetic plan',
  url: 'https://example.atlassian.net/browse/DL-11',
  dueDate: '2026-12-02',
};
const handover: DueJiraIssue = {
  key: 'DL-12',
  summary: 'Hand over the synthetic notes',
  url: 'https://example.atlassian.net/browse/DL-12',
  dueDate: '2026-12-04',
};

/** Ada's reads of her example site, as the sync makes them. */
class AdaReads {
  static replace(props: {
    issues: DueJiraIssue[];
    connectionId?: string;
    resolveDueBefore?: string | null;
  }) {
    return JiraDueDatabase.required(store).needsYou.replaceJiraDue({
      userId: jiraPeople.ada,
      connectionId: props.connectionId ?? jiraSites.adaExample,
      issues: props.issues,
      resolveDueBefore: props.resolveDueBefore ?? null,
    });
  }

  static async openKeys(): Promise<string[]> {
    const open = await JiraDueDatabase.required(store).needsYou.listOpen({
      userId: jiraPeople.ada,
    });
    return open.flatMap((item) =>
      item.kind === 'jira_due_issue' ? [item.issue.key] : [],
    );
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await JiraDueDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_needs_you_item_jira_issues',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
  await store?.addSite({
    id: jiraSites.adaExample,
    connectedBy: jiraPeople.ada,
  });
  await store?.addSite({
    id: jiraSites.adaOther,
    connectedBy: jiraPeople.ada,
    site: 'other.atlassian.net',
  });
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('Jira due issues opening', () => {
  it('opens an item for each issue and not again while it stays open', async () => {
    const first = await AdaReads.replace({ issues: [report, review] });
    const repeat = await AdaReads.replace({ issues: [report, review] });

    expect(first.opened.map(({ issue }) => issue.key)).toEqual([
      'DL-10',
      'DL-11',
    ]);
    expect(first.opened[0]).toMatchObject({
      kind: 'jira_due_issue',
      issue: report,
      resolvedAt: null,
    });
    expect(repeat).toEqual({ opened: [], changed: [], resolved: [] });
  });

  it('updates an open item whose due date or summary changed instead of opening another', async () => {
    const [opened] = (await AdaReads.replace({ issues: [report] })).opened;

    const next = await AdaReads.replace({
      issues: [{ ...report, dueDate: '2026-12-03', summary: 'Renamed' }],
    });

    expect(next.opened).toEqual([]);
    expect(next.changed).toMatchObject([
      { id: opened?.id, issue: { dueDate: '2026-12-03', summary: 'Renamed' } },
    ]);
  });

  it('keeps each connection’s issues apart, even with the same key', async () => {
    await AdaReads.replace({ issues: [report] });
    const otherUrl = 'https://other.atlassian.net/browse/DL-10';

    const other = await AdaReads.replace({
      connectionId: jiraSites.adaOther,
      issues: [{ ...report, url: otherUrl }],
    });
    await AdaReads.replace({ connectionId: jiraSites.adaOther, issues: [] });

    expect(other.opened).toHaveLength(1);
    expect(await AdaReads.openKeys()).toEqual(['DL-10']);
  });
});

describe.skipIf(databaseUrl === null)('Jira due issues resolving', () => {
  it('resolves an issue the next read no longer finds, and keeps the rest', async () => {
    await AdaReads.replace({ issues: [report, review] });

    const next = await AdaReads.replace({ issues: [review] });

    expect(next.resolved).toMatchObject([
      { issue: { key: 'DL-10' }, resolvedAt: expect.any(String) },
    ]);
    expect(await AdaReads.openKeys()).toEqual(['DL-11']);
  });

  it('opens an issue again when it returns after being resolved', async () => {
    await AdaReads.replace({ issues: [report] });
    await AdaReads.replace({ issues: [] });

    const back = await AdaReads.replace({ issues: [report] });

    expect(back.opened).toMatchObject([{ issue: { key: 'DL-10' } }]);
  });

  it('resolves only the issues due before the last one a capped read kept', async () => {
    await AdaReads.replace({ issues: [report, review, handover] });

    const capped = await AdaReads.replace({
      issues: [],
      resolveDueBefore: review.dueDate,
    });

    expect(capped.resolved.map(({ issue }) => issue.key)).toEqual(['DL-10']);
    expect((await AdaReads.openKeys()).toSorted()).toEqual(['DL-11', 'DL-12']);
  });
});

describe.skipIf(databaseUrl === null)('Jira due issues visibility', () => {
  it('lists an item only to the person it was raised for', async () => {
    await AdaReads.replace({ issues: [report] });

    const { needsYou } = JiraDueDatabase.required(store);

    expect(await needsYou.listOpen({ userId: jiraPeople.grace })).toEqual([]);
  });

  it('deletes a connection’s items with the connection', async () => {
    const { database } = JiraDueDatabase.required(store);
    await AdaReads.replace({ issues: [report] });

    await database.orm
      .delete(connectionTable)
      .where(eq(connectionTable.id, jiraSites.adaExample));

    expect(await AdaReads.openKeys()).toEqual([]);
  });
});
