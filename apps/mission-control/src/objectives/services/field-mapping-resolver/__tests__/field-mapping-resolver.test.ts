import { describe, expect, it } from 'vitest';

import { ResolvedChoices } from '#src/objectives/services/field-mapping-resolver/__tests__/support/resolved-choices.ts';

describe('StoredFieldMappingResolver on an unmapped scope', () => {
  it('reads GitHub priority from P labels and gives no due date', async () => {
    const scope = (await ResolvedChoices.resolve({ provider: 'github' }))(
      'acme',
    );

    expect(scope.priorityField).toBeNull();
    expect(scope.dueDateField).toBeNull();
    expect(['P2', 'High'].map((raw) => scope.priorityOf(raw))).toEqual([
      'P2',
      null,
    ]);
  });

  it('reads Jira’s system Priority by the rule and its system Due date', async () => {
    const scope = (await ResolvedChoices.resolve({ provider: 'jira' }))('NBND');

    expect(scope.priorityField?.id).toBe('priority');
    expect(scope.dueDateField?.id).toBe('duedate');
    expect(scope.priorityOf('Urgent')).toBe('P1');
  });
});

describe('StoredFieldMappingResolver on a mapped scope', () => {
  it('takes an override over the default, including none', async () => {
    const value = { scopeNodeId: 'acme', fieldId: 'Severity' };
    const fieldsOf = await ResolvedChoices.resolve({
      provider: 'github',
      choices: [ResolvedChoices.choice('acme', 'priority', 'Severity')],
      overrides: [
        { ...value, rawValue: 'High', priority: 'P3' },
        { ...value, rawValue: 'Medium', priority: 'none' },
      ],
    });

    const scope = fieldsOf('Acme');

    expect(
      ['High', 'Medium', 'Low'].map((raw) => scope.priorityOf(raw)),
    ).toEqual(['P3', null, 'P3']);
    expect(scope.dueDateField).toBeNull();
  });

  it('never applies one Jira space’s choice to another', async () => {
    const fieldsOf = await ResolvedChoices.resolve({
      provider: 'jira',
      choices: [
        ResolvedChoices.choice('NBND', 'due_date', 'customfield_1'),
        ResolvedChoices.choice('FRT', 'due_date', 'customfield_2'),
      ],
    });

    expect(
      ['NBND', 'FRT', 'OPS'].map((key) => fieldsOf(key).dueDateField?.id),
    ).toEqual(['customfield_1', 'customfield_2', 'duedate']);
  });
});

describe('StoredFieldMappingResolver listing a Jira connection’s fields', () => {
  it('gathers the fields chosen for each space under its key', async () => {
    const mapping = await ResolvedChoices.jiraFields([
      ResolvedChoices.choice('NBND', 'priority', 'customfield_1'),
      ResolvedChoices.choice('NBND', 'due_date', 'customfield_2'),
      ResolvedChoices.choice('FRT', 'due_date', 'customfield_3'),
    ]);

    expect(mapping.bySpace).toEqual({
      NBND: {
        priorityFieldId: 'customfield_1',
        dueDateFieldId: 'customfield_2',
      },
      FRT: { dueDateFieldId: 'customfield_3' },
    });
  });
});

describe('StoredFieldMappingResolver naming the fields a GitHub read asks for', () => {
  it('keys each organization’s field names by its login in lower case', async () => {
    const fields = await ResolvedChoices.githubFields([
      ResolvedChoices.choice('Acme', 'priority', 'Severity'),
      ResolvedChoices.choice('Acme', 'due_date', 'Deadline'),
      ResolvedChoices.choice('globex', 'due_date', 'Ship by'),
    ]);

    expect(fields).toEqual({
      acme: { priorityField: 'Severity', dueDateField: 'Deadline' },
      globex: { dueDateField: 'Ship by' },
    });
  });
});
