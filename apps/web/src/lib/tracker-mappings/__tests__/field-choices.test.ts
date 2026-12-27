import { describe, expect, it } from 'vitest';
import { ServedMapping } from '#lib/tracker-mappings/__tests__/support/served-mapping.ts';
import { FieldChoices } from '#lib/tracker-mappings/field-choices.ts';

const space = {
  ...ServedMapping.seeded(),
  provider: 'jira' as const,
  dueDateField: { id: 'duedate', name: 'Due date' },
};

describe('FieldChoices', () => {
  it('offers Labels and each single-select field to an organization', () => {
    const organization = ServedMapping.seeded();

    expect(
      FieldChoices.priority(organization).options.map(({ label }) => label),
    ).toEqual(['Labels', 'Severity']);
    expect(
      FieldChoices.dueDate(organization).options.map(({ label }) => label),
    ).toEqual(['None', 'Ship date']);
  });

  it('offers a space Jira’s own Priority and Due date', () => {
    expect(
      FieldChoices.priority(space).options.map(({ label }) => label),
    ).toEqual(['Priority', 'Severity']);
    expect(
      FieldChoices.dueDate(space).options.map(({ label }) => label),
    ).toEqual(['None', 'Due date', 'Ship date']);
    expect(FieldChoices.dueDate(space).selected).toBe('duedate');
  });

  it('keeps the chosen field offered when the tracker lists none', () => {
    const unlisted = { ...ServedMapping.seeded(), fields: [] };

    expect(FieldChoices.priority(unlisted)).toMatchObject({
      selected: 'Severity',
      options: [{ label: 'Labels' }, { label: 'Severity' }],
    });
  });
});
