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

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { ownedId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import {
  acme,
  severity,
  seenValues,
  StoredFieldMappings,
} from '#src/objectives/repositories/field-mappings/__tests__/support/stored-field-mappings.ts';
import { trackerMappingTable } from '#src/objectives/repositories/tracker-mappings/tracker-mappings-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const stored = new StoredFieldMappings();
const owned = { workspaceId: foundingWorkspaceId, connectionId: ownedId };

beforeAll(async () => {
  await stored.open({
    serverUrl: databaseUrl,
    name: 'dash_test_field_mapping_repository',
  });
});

beforeEach(async () => {
  await stored.reset();
});

afterAll(async () => {
  await stored.close();
});

describe.skipIf(databaseUrl === null)('an organization’s mapping', () => {
  it('serves every Project of the organization with one choice and row', async () => {
    await stored.chooseSeverity();
    await stored.see('High');

    await stored.setRow(acme, 'P1', []);
    await stored.setRow(acme, 'P3', ['High']);

    expect(await stored.highByProject()).toEqual([
      ['PVT_north', severity.id, 'P3'],
      ['PVT_south', severity.id, 'P3'],
    ]);
  });
});

describe.skipIf(databaseUrl === null)('priority values', () => {
  it('places each value by default, and leaves one taken out when it is seen again', async () => {
    await stored.chooseSeverity();
    await stored.see('High', 'Someday', 'High');
    expect(await stored.repository().prioritiesOf(owned)).toEqual([
      { ...seenValues.high, priority: 'P1' },
    ]);

    await stored.setRow(acme, 'P1', []);
    await stored.see('High');

    expect(await stored.repository().prioritiesOf(owned)).toEqual([]);
  });

  it('keeps one value, however a read spells its scope', async () => {
    await stored.chooseSeverity();

    for (const scopeNodeId of ['ACME', 'acme']) {
      await stored.repository().recordSeen({
        workspaceId: foundingWorkspaceId,
        connectionId: ownedId,
        values: [{ ...seenValues.high, scopeNodeId }],
      });
    }

    expect(await stored.repository().prioritiesOf(owned)).toEqual([
      { ...seenValues.high, priority: 'P1' },
    ]);
  });
});

describe.skipIf(databaseUrl === null)('a connection that goes', () => {
  it('leaves the workspace’s mapping behind', async () => {
    await stored.chooseSeverity();
    await stored.see('High');
    const { system } = stored.database.database;

    await system.delete(connectionTable).where(eq(connectionTable.id, ownedId));

    const kept = await system.select().from(trackerMappingTable);
    expect(kept.map(({ scopeKey }) => scopeKey)).toEqual(['github:acme']);
  });
});
