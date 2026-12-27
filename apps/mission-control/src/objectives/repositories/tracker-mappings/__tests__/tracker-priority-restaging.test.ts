import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { GithubSeverityReads } from '#src/objectives/__tests__/support/field-mappings/github-severity-reads.ts';
import { jiraSiteId } from '#src/objectives/__tests__/support/jira-reconciling.ts';
import {
  fixedNow,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import {
  acme,
  StoredFieldMappings,
} from '#src/objectives/repositories/field-mappings/__tests__/support/stored-field-mappings.ts';
import {
  sevOne,
  StoredSeverities,
} from '#src/objectives/repositories/field-mappings/__tests__/support/stored-severities.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const stored = new StoredFieldMappings();
const severities = new StoredSeverities({ stored });

beforeAll(async () => {
  await stored.open({
    serverUrl: databaseUrl,
    name: 'dash_test_priority_restaging',
  });
});

beforeEach(async () => {
  await stored.reset();
  if (databaseUrl !== null) {
    await severities.read();
  }
});

afterAll(async () => {
  await stored.close();
});

describe.skipIf(databaseUrl === null)('TrackerPriorityRestaging', () => {
  it('moves only the space’s tickets that hold the value, and back on reset', async () => {
    await severities.choose();

    await stored.repository().setValue({ ...sevOne, priority: 'P2' });

    expect(await severities.tickets()).toEqual([
      ['NBND-1', 'P2', 'Sev 1', '2026-12-31'],
      ['NBND-2', null, 'Sev 2', '2026-12-31'],
      ['FRT-7', null, 'Sev 1', '2026-12-31'],
      ['NBND-3', 'P1', 'Urgent', '2026-12-31'],
    ]);

    await stored.repository().reset(sevOne);

    expect(await severities.priorities()).toEqual([null, null, null, 'P1']);
  });

  it('returns tickets to the value’s default priority on reset', async () => {
    const urgent = { ...sevOne, rawValue: 'Urgent' };
    await severities.choose();
    await stored.repository().setValue({ ...urgent, priority: 'P3' });
    expect(await severities.priorities()).toEqual([null, null, null, 'P3']);

    await stored.repository().reset(urgent);

    expect(await severities.priorities()).toEqual([null, null, null, 'P1']);
  });

  it('stores and moves nothing while the space has chosen no priority field', async () => {
    const high = { fieldId: 'priority', rawValue: 'High' };
    await severities.read({ held: high });
    const value = { ...sevOne, ...high, priority: 'P2' } as const;

    expect(await stored.repository().setValue(value)).toBeNull();

    expect(
      await stored.repository().prioritiesOf({ connectionId: jiraSiteId }),
    ).toEqual([]);
    expect(await severities.priorities()).toEqual([null, null, null, null]);
  });

  it('gives a value taken out of every row no priority when it is read again', async () => {
    const urgent = { ...sevOne, rawValue: 'Urgent' };
    await severities.choose();

    await stored.repository().setValue({ ...urgent, priority: 'none' });
    await severities.choose();

    expect(await severities.priorities()).toEqual([null, null, null, null]);
    expect(
      await stored.repository().prioritiesOf({ connectionId: jiraSiteId }),
    ).toEqual([]);
  });

  it('leaves tickets alone for a same-named value of a newly chosen field', async () => {
    const impact = { id: 'customfield_2', name: 'Impact' };
    await severities.choose();
    await severities.choose(impact);
    await stored.repository().recordSeen({
      connectionId: jiraSiteId,
      values: [{ ...sevOne, fieldId: impact.id }],
    });

    const changed = await stored
      .repository()
      .setValue({ ...sevOne, fieldId: impact.id, priority: 'P2' });

    expect(changed).toEqual({ workspaceId: foundingWorkspaceId });
    expect(await severities.priorities()).toEqual([null, null, null, null]);
  });
});

describe.skipIf(databaseUrl === null)(
  'TrackerPriorityRestaging of GitHub tickets',
  () => {
    it.each(['orgs', 'users'] as const)(
      'moves the tickets whose epic is first in one of the owner’s Projects, at an /%s/ address',
      async (ownerPath) => {
        await stored.database.writer.replace({
          connectionId: ownedId,
          records: TrackerRecords.from(
            GithubSeverityReads.of(
              { T1: ['acme'], T2: ['globex', 'acme'] },
              ownerPath,
            ),
          ),
          truncated: false,
          droppedKeys: [],
          syncedAt: fixedNow,
        });
        await stored.chooseSeverity();
        await stored.see('High');

        await stored.repository().setValue({
          ...acme,
          setting: 'value',
          fieldId: 'Severity',
          rawValue: 'High',
          priority: 'P2',
        });

        const connection = (
          await stored.database.reader.recordsFor({
            workspaceId: foundingWorkspaceId,
          })
        ).find(({ connectionId }) => connectionId === ownedId);
        expect(
          connection?.records.tickets
            .map(({ nodeId, priority }) => [nodeId, priority])
            .toSorted(),
        ).toEqual([
          ['T1', 'P2'],
          ['T2', null],
        ]);
      },
    );
  },
);
