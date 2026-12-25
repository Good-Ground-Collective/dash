import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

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
  it('moves only the space’s tickets that hold the value, and back to the default on reset', async () => {
    await severities.choose();

    await stored.repository().setValue({ ...sevOne, priority: 'P2' });

    expect(await severities.tickets()).toEqual([
      ['NBND-1', 'P2', 'Sev 1', '2026-12-31'],
      ['NBND-2', null, 'Sev 2', '2026-12-31'],
      ['FRT-7', null, 'Sev 1', '2026-12-31'],
    ]);

    await stored.repository().reset(sevOne);

    expect(
      (await severities.tickets()).map(([, priority]) => priority),
    ).toEqual([null, null, null]);
  });

  it('leaves tickets alone for a value of a field the space no longer reads', async () => {
    await stored.repository().setValue({ ...sevOne, priority: 'P2' });

    expect(
      (await severities.tickets()).map(([, priority]) => priority),
    ).toEqual([null, null, null]);
  });
});
