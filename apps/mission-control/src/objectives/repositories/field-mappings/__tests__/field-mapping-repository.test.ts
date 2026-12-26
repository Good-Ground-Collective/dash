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
import { nbnd } from '#src/objectives/__tests__/support/field-mappings/jira-severity.ts';
import {
  adaId,
  graceId,
  otherWorkspaceId,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import {
  acme,
  severity,
  seenValues,
  StoredFieldMappings,
} from '#src/objectives/repositories/field-mappings/__tests__/support/stored-field-mappings.ts';
import {
  trackerFieldChoiceTable,
  trackerPriorityValueTable,
} from '#src/objectives/repositories/field-mappings/field-mappings-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const databaseUrl = inject('databaseUrl');
const stored = new StoredFieldMappings();
const founding = { workspaceId: foundingWorkspaceId };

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

describe.skipIf(databaseUrl === null)('listing field mappings', () => {
  it('lists one mapping for an organization’s Projects and one for each Jira space', async () => {
    const mappings = await stored
      .repository()
      .listFor({ userId: adaId, ...founding });

    expect(
      mappings.map(({ scopeNodeId, title, account }) => [
        scopeNodeId,
        title,
        account,
      ]),
    ).toEqual([
      ['acme', 'acme', 'acme'],
      ['FRT', 'acme.atlassian.net', 'Ada Example'],
      ['NBND', 'acme.atlassian.net', 'Ada Example'],
    ]);
    expect(
      await stored.repository().listFor({ userId: graceId, ...founding }),
    ).toEqual([]);
  });

  it('keeps each Jira space’s choice to itself', async () => {
    const repository = stored.repository();

    await repository.setChoice({
      ...nbnd,
      setting: 'field',
      kind: 'due_date',
      field: { id: 'customfield_1', name: 'Ship date' },
    });
    await repository.setChoice({
      ...nbnd,
      scopeNodeId: 'frt',
      setting: 'field',
      kind: 'due_date',
      field: { id: 'customfield_2', name: 'Freight date' },
    });

    const mappings = await repository.listFor({ userId: adaId, ...founding });
    expect(
      mappings.map(({ scopeNodeId, dueDateField }) => [
        scopeNodeId,
        dueDateField?.id ?? null,
      ]),
    ).toEqual([
      ['acme', null],
      ['FRT', 'customfield_2'],
      ['NBND', 'customfield_1'],
    ]);
  });
});

describe.skipIf(databaseUrl === null)('an organization’s mapping', () => {
  it('serves every Project of the organization with one choice and override', async () => {
    await stored.chooseSeverity();
    await stored.see('High');

    await stored.repository().setValue({
      ...acme,
      setting: 'value',
      fieldId: severity.id,
      rawValue: 'High',
      priority: 'P3',
    });

    expect(await stored.highByProject()).toEqual([
      ['PVT_north', severity.id, 'P3'],
      ['PVT_south', severity.id, 'P3'],
    ]);
  });
});

describe.skipIf(databaseUrl === null)('priority values', () => {
  it('stores each value with its default and keeps the override when it is seen again', async () => {
    const repository = stored.repository();
    await stored.chooseSeverity();
    await stored.see('High', 'Someday', 'High');

    await repository.setValue({
      ...acme,
      setting: 'value',
      fieldId: severity.id,
      rawValue: 'High',
      priority: 'none',
    });
    await stored.see('High');

    const [mapping] = await repository.listFor({ userId: adaId, ...founding });
    expect(mapping?.values).toEqual([
      { rawValue: 'High', defaultPriority: 'P1', overridePriority: 'none' },
      { rawValue: 'Someday', defaultPriority: null, overridePriority: null },
    ]);
    expect(await repository.overridesOf({ connectionId: ownedId })).toEqual([
      { ...seenValues.high, priority: 'none' },
    ]);
  });

  it('clears a value’s override and a field choice on reset', async () => {
    const repository = stored.repository();
    const value = { fieldId: severity.id, rawValue: 'High' };
    await stored.chooseSeverity();
    await stored.see('High');
    await repository.setValue({
      ...acme,
      ...value,
      setting: 'value',
      priority: 'P3',
    });

    await repository.reset({ ...acme, ...value, setting: 'value' });
    expect(await repository.overridesOf({ connectionId: ownedId })).toEqual([]);

    await repository.reset({ ...acme, setting: 'field', kind: 'priority' });
    expect(await repository.choicesOf({ connectionId: ownedId })).toEqual([]);
  });
});

describe.skipIf(databaseUrl === null)('a scope spelled in another case', () => {
  it('keeps one value, open to change, however a read spells its scope', async () => {
    const repository = stored.repository();
    const value = { fieldId: severity.id, rawValue: 'High' };
    const seeAs = (scopeNodeId: string) =>
      repository.recordSeen({
        connectionId: ownedId,
        values: [{ ...value, scopeNodeId }],
      });
    const listedValues = async () =>
      (await repository.listFor({ userId: adaId, ...founding }))[0]?.values;
    const change = { ...acme, ...value, setting: 'value' } as const;
    await stored.chooseSeverity();
    await seeAs('ACME');

    expect(await repository.setValue({ ...change, priority: 'P3' })).toEqual(
      founding,
    );
    await seeAs('acme');
    expect(await listedValues()).toEqual([
      { rawValue: 'High', defaultPriority: 'P1', overridePriority: 'P3' },
    ]);

    expect(await repository.reset(change)).toEqual(founding);
    expect(await listedValues()).toEqual([
      { rawValue: 'High', defaultPriority: 'P1', overridePriority: null },
    ]);
  });
});

describe.skipIf(databaseUrl === null)('refusing field mapping writes', () => {
  it('changes nothing for another person, an unknown scope or an unseen value', async () => {
    const repository = stored.repository();
    const field = { setting: 'field', kind: 'priority' } as const;

    const answers = [
      await repository.setChoice({
        ...acme,
        ...field,
        userId: graceId,
        field: severity,
      }),
      await repository.reset({ ...acme, ...field, userId: graceId }),
      await repository.setChoice({
        ...acme,
        ...field,
        scopeNodeId: 'other',
        field: severity,
      }),
      await repository.setValue({
        ...acme,
        setting: 'value',
        fieldId: severity.id,
        rawValue: 'Never seen',
        priority: 'P1',
      }),
    ];

    expect(answers).toEqual([null, null, null, null]);
    expect(await repository.choicesOf({ connectionId: ownedId })).toEqual([]);
  });

  it('answers the workspace of the connection it changed', async () => {
    const { orm } = stored.database.database;
    await orm
      .insert(workspaceTable)
      .values({ id: otherWorkspaceId, name: 'Elsewhere' })
      .onConflictDoNothing();
    await orm
      .update(connectionTable)
      .set({ workspaceId: otherWorkspaceId })
      .where(eq(connectionTable.id, ownedId));

    const changed = await stored.repository().setChoice({
      ...acme,
      setting: 'field',
      kind: 'priority',
      workspaceId: otherWorkspaceId,
      field: severity,
    });

    expect(changed).toEqual({ workspaceId: otherWorkspaceId });
  });

  it('deletes the choices and values with their connection', async () => {
    await stored.chooseSeverity();
    await stored.see('High');
    const { orm } = stored.database.database;

    await orm.delete(connectionTable).where(eq(connectionTable.id, ownedId));

    expect(await orm.select().from(trackerFieldChoiceTable)).toEqual([]);
    expect(await orm.select().from(trackerPriorityValueTable)).toEqual([]);
  });
});

describe.skipIf(databaseUrl === null)('writing during a read', () => {
  const dueDate = {
    ...nbnd,
    setting: 'field',
    kind: 'due_date',
    field: { id: 'customfield_1', name: 'Ship date' },
  } as const;

  it('waits for the read to finish storing', async () => {
    let isWritten = false;
    let written = Promise.resolve();

    await stored.whileJiraSiteIsStoring(async () => {
      written = stored
        .repository()
        .setChoice(dueDate)
        .then(() => {
          isWritten = true;
        });
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(isWritten).toBe(false);
    });
    await written;

    expect(isWritten).toBe(true);
  });

  it('refuses another person without waiting on the read', async () => {
    await stored.whileJiraSiteIsStoring(async () => {
      const changed = await stored
        .repository()
        .setChoice({ ...dueDate, userId: graceId });

      expect(changed).toBeNull();
    });
  });
});
