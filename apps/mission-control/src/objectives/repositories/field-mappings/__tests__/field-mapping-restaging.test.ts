import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { jiraSiteId } from '#src/objectives/__tests__/support/jira-reconciling.ts';
import { StoredFieldMappings } from '#src/objectives/repositories/field-mappings/__tests__/support/stored-field-mappings.ts';
import {
  sevOne,
  StoredSeverities,
} from '#src/objectives/repositories/field-mappings/__tests__/support/stored-severities.ts';

const databaseUrl = inject('databaseUrl');
const stored = new StoredFieldMappings();
const severities = new StoredSeverities({ stored });

beforeAll(async () => {
  await stored.open({
    serverUrl: databaseUrl,
    name: 'dash_test_field_mapping_restaging',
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

describe.skipIf(databaseUrl === null)('FieldMappingRestaging', () => {
  it('moves only the space’s tickets that hold the value, and back on reset', async () => {
    await severities.choose();

    await stored.repository().setValue({ ...sevOne, priority: 'P2' });

    expect(await severities.tickets()).toEqual([
      ['NBND-1', 'P2', 'Sev 1', '2026-12-31'],
      ['NBND-2', null, 'Sev 2', '2026-12-31'],
      ['FRT-7', null, 'Sev 1', '2026-12-31'],
      ['NBND-3', null, 'Urgent', '2026-12-31'],
    ]);

    await stored.repository().reset(sevOne);

    expect(await severities.priorities()).toEqual([null, null, null, null]);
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

    expect(await stored.repository().setValue(value)).toBe(false);

    expect(
      await stored.repository().overridesOf({ connectionId: jiraSiteId }),
    ).toEqual([]);
    expect(await severities.priorities()).toEqual([null, null, null, null]);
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

    expect(changed).toBe(true);
    expect(await severities.priorities()).toEqual([null, null, null, null]);
  });
});
