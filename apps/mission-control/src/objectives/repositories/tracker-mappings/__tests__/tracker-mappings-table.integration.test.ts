import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { FieldMappingMove } from '#src/objectives/repositories/tracker-mappings/__tests__/support/field-mapping-move.ts';

const databaseUrl = inject('databaseUrl');
const move = new FieldMappingMove();

beforeAll(async () => {
  if (databaseUrl !== null) {
    await move.run({
      serverUrl: databaseUrl,
      name: 'dash_test_field_mapping_move',
    });
  }
});

afterAll(async () => {
  await move.close();
});

describe.skipIf(databaseUrl === null)('0137_move_field_mappings', () => {
  it('keeps one mapping for each workspace and scope, with its chosen fields', async () => {
    expect(
      await move.rows(`
        select scope_key, priority_field, priority_field_name, due_date_field, due_date_field_name
        from tracker_mapping order by scope_key`),
    ).toEqual([
      ['github:acme', 'Severity', 'Severity', 'Deadline', 'Deadline'],
      ['jira:acme.atlassian.net/NBND', 'customfield_1', 'Impact', null, null],
    ]);
  });

  it('places each value of the chosen field by its override, else its default', async () => {
    expect(
      await move.rows(`
        select m.scope_key, v.value, v.priority
        from tracker_mapping_priority_value v join tracker_mapping m on m.id = v.mapping_id
        order by m.scope_key, v.value`),
    ).toEqual([
      ['github:acme', 'High', 'P3'],
      ['github:acme', 'Medium', 'P2'],
      ['github:acme', 'Someday', 'P1'],
      ['jira:acme.atlassian.net/NBND', 'Sev 1', 'P2'],
    ]);
  });

  it('records each value of the chosen field as seen, with the tickets that carry it', async () => {
    expect(
      await move.rows(`
        select m.scope_key, s.value, s.ticket_count
        from tracker_mapping_seen_value s join tracker_mapping m on m.id = s.mapping_id
        where s.kind = 'priority' order by m.scope_key, s.value`),
    ).toEqual([
      ['github:acme', 'High', 1],
      ['github:acme', 'Low', 0],
      ['github:acme', 'Medium', 0],
      ['github:acme', 'Someday', 0],
      ['jira:acme.atlassian.net/NBND', 'Sev 1', 1],
    ]);
  });

  it('drops the old tables', async () => {
    expect(
      await move.rows(`
        select to_regclass('tracker_field_choice') as choices, to_regclass('tracker_priority_value') as values_table`),
    ).toEqual([[null, null]]);
  });
});
