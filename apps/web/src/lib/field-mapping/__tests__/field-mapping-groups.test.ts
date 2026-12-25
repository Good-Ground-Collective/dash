import { describe, expect, it } from 'vitest';
import { FieldMappingGroups } from '#lib/field-mapping/field-mapping-groups.ts';

const github = '0b7d6a1e-1111-4c1a-9a51-2f1f6a3c0003';
const jira = '0b7d6a1e-2222-4c1a-9a51-2f1f6a3c0003';

const list = {
  connectionId: github,
  provider: 'github',
  scopeNodeId: 'PVT_launch',
  title: 'Public launch',
  account: 'acme-labs',
  statuses: [],
};
const space = {
  connectionId: jira,
  provider: 'jira',
  scopeNodeId: 'NBND',
  title: 'acme.atlassian.net',
  account: 'Ada Example',
  priorityField: null,
  dueDateField: null,
  values: [],
};

describe('FieldMappingGroups', () => {
  it('puts each connection’s status lists with its scopes’ mappings, even with only one', () => {
    const mappings = [{ ...space, scopeNodeId: 'FRT' }, space];

    expect(FieldMappingGroups.of({ lists: [list], mappings })).toEqual([
      { connectionId: github, lists: [list], mappings: [] },
      { connectionId: jira, lists: [], mappings },
    ]);
  });
});
