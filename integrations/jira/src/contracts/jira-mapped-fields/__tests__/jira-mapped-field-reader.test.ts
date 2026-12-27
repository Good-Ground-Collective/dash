import type { FollowedWorkFieldMapping } from '@dash/integrations-core';
import { afterEach, describe, expect, it } from 'vitest';

import type { FakeJiraIssue } from '#src/__tests__/support/fake-jira-contracts.ts';
import { TrackerJira } from '#src/__tests__/support/tracker-jira.ts';

const bySpace = {
  NBND: {
    priorityFieldId: 'customfield_10',
    dueDateFieldId: 'customfield_11',
  },
  FRT: { dueDateFieldId: 'customfield_12' },
};
const fieldMapping: FollowedWorkFieldMapping = { bySpace };

const epic: FakeJiraIssue = {
  key: 'NBND-1',
  summary: 'Epic',
  issueType: 'Epic',
  priority: 'Medium',
  dueDate: '2026-10-01',
  customFields: { customfield_11: '2027-01-01' },
};

/** Children of one epic, read with the fields of `bySpace`. */
class MappedRead {
  /** A child that fills every field either space maps, plus Jira's own. */
  static child(key: string): FakeJiraIssue {
    return {
      key,
      summary: key,
      issueType: 'Task',
      parent: 'NBND-1',
      priority: 'Highest',
      dueDate: '2026-11-01',
      customFields: {
        customfield_10: { value: 'Sev 1' },
        customfield_11: '2026-11-02',
        customfield_12: '2026-11-03',
      },
    };
  }

  static async of(tickets: FakeJiraIssue[], mapped = fieldMapping) {
    jira = await TrackerJira.start([epic, ...tickets]);
    return jira.tracker(['NBND-1'], mapped).read();
  }
}

let jira: TrackerJira;

afterEach(async () => {
  await jira.stop();
});

describe('JiraMappedFieldReader', () => {
  it('reads each space’s own fields, and Jira’s own where a space maps none', async () => {
    const { tickets } = await MappedRead.of(
      ['NBND-2', 'FRT-3', 'OPS-4'].map((key) => MappedRead.child(key)),
    );

    expect(
      tickets.map(({ priorityFieldId, priorityRaw, dueDate }) => [
        priorityFieldId,
        priorityRaw,
        dueDate,
      ]),
    ).toEqual([
      ['customfield_10', 'Sev 1', '2026-11-02'],
      ['priority', 'Highest', '2026-11-03'],
      ['priority', 'Highest', '2026-11-01'],
    ]);
  });

  it('reads no due date for a space that turned it off', async () => {
    const { tickets } = await MappedRead.of([MappedRead.child('OPS-4')], {
      bySpace: { OPS: { dueDateFieldId: null } },
    });

    expect(tickets[0]?.dueDate).toBeNull();
  });

  it('reads an empty mapped field as none, never the system field’s value', async () => {
    const { tickets } = await MappedRead.of([
      { ...MappedRead.child('NBND-2'), customFields: {} },
    ]);

    expect(tickets[0]).toMatchObject({ priorityRaw: null, dueDate: null });
  });

  it('asks for the mapped fields on the children search only, and leaves the epic as it was', async () => {
    const { epics } = await MappedRead.of([MappedRead.child('NBND-2')]);

    const asked = jira.jira.requests.map(({ body }) =>
      body.fields.filter((field) => field.startsWith('customfield_')),
    );
    expect(asked).toEqual([
      [],
      ['customfield_10', 'customfield_11', 'customfield_12'],
    ]);
    expect(epics[0]).toMatchObject({ priority: 'P2', dueDate: '2026-10-01' });
  });
});
