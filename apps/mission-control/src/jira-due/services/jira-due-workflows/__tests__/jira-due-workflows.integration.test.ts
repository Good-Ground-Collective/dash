import { TrackerRateLimitedError } from '@dash/integrations-core';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { DbosJiraDueFixture } from '#src/jira-due/__tests__/support/dbos-jira-due-fixture.ts';
import { jiraPeople } from '#src/jira-due/__tests__/support/jira-due-database.ts';
import { syntheticIssue } from '#src/jira-due/__tests__/support/scripted-due-work-reader.ts';

const databaseUrl = inject('databaseUrl');
const fixture = new DbosJiraDueFixture({
  databaseUrl: databaseUrl ?? 'postgres://unused@127.0.0.1/unused',
  name: 'dash_test_jira_due_workflows',
});

beforeAll(async () => {
  if (databaseUrl !== null) {
    await fixture.launch();
  }
});

beforeEach(async () => {
  if (databaseUrl !== null) {
    await fixture.begin();
  }
});

afterAll(async () => {
  await fixture.stop();
});

class AdaItems {
  static async openKeys(): Promise<string[]> {
    const open = await fixture.records.needsYou.listOpen({
      userId: jiraPeople.ada,
    });
    return open.flatMap((item) =>
      item.kind === 'jira_due_issue' ? [item.issue.key] : [],
    );
  }
}

describe.skipIf(databaseUrl === null)('Jira due issues on DBOS', () => {
  it('raises what is due on a tick and clears it on a later one once it is not', async () => {
    fixture.reader.work = {
      items: [syntheticIssue.overdue, syntheticIssue.thisWeek],
      truncated: false,
    };
    await fixture.tick();
    expect((await AdaItems.openKeys()).toSorted()).toEqual(['DL-10', 'DL-11']);

    fixture.reader.work = {
      items: [syntheticIssue.thisWeek],
      truncated: false,
    };
    await fixture.tick();

    expect(await AdaItems.openKeys()).toEqual(['DL-11']);
    expect(fixture.published.map(({ type }) => type)).toEqual([
      'needs-you.opened',
      'needs-you.opened',
      'needs-you.resolved',
    ]);
  }, 30_000);

  it('pauses a rate-limited connection on its schedule, and clears nothing meanwhile', async () => {
    fixture.reader.work = { items: [syntheticIssue.overdue], truncated: false };
    await fixture.tick();

    fixture.reader.failure = new TrackerRateLimitedError({
      provider: 'jira',
      resetAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    await fixture.tick();
    fixture.reader.failure = null;
    fixture.reader.work = { items: [], truncated: false };
    await fixture.tick();
    await fixture.tick();

    expect(fixture.reader.reads).toHaveLength(2);
    expect(await AdaItems.openKeys()).toEqual(['DL-10']);
  }, 30_000);
});
