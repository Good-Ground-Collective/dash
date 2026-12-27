import { describe, expect, it } from 'vitest';
import { ServedMapping } from '#lib/tracker-mappings/__tests__/support/served-mapping.ts';
import { PriorityView } from '#lib/tracker-mappings/priority-view.ts';

describe('PriorityView', () => {
  it('offers the field’s unplaced options and seen values with their counts', () => {
    expect(PriorityView.unplaced(ServedMapping.seeded())).toEqual([
      { value: 'Low', ticketCount: 0 },
      { value: 'Someday', ticketCount: 1 },
    ]);
  });

  it('lists a space field’s options, then the other seen values, for an admin token', () => {
    const space = ServedMapping.seededSpace(['Critical', 'Major']);

    expect(PriorityView.unplaced(space)).toEqual([
      { value: 'Critical', ticketCount: 3 },
      { value: 'Major', ticketCount: 0 },
      { value: 'Blocker', ticketCount: 1 },
    ]);
  });

  it('offers each row the seen values of a space field for a non-admin token', () => {
    const space = ServedMapping.seededSpace([]);
    const seen = [
      { value: 'Critical', ticketCount: 3 },
      { value: 'Blocker', ticketCount: 1 },
    ];

    expect(PriorityView.unplaced(space)).toEqual(seen);
    expect(PriorityView.rows(space).map(({ offered }) => offered)).toEqual([
      seen,
      seen,
      seen,
    ]);
  });

  it('offers nothing for an organization reading labels', () => {
    const mapping = PriorityView.withField(ServedMapping.seeded(), null);

    expect(PriorityView.unplaced(mapping)).toEqual([]);
  });

  it('reads labels only for an organization with no priority field', () => {
    const chosen = ServedMapping.seeded();
    const organization = PriorityView.withField(chosen, null);
    const space = { ...organization, provider: 'jira' as const };

    expect(PriorityView.readsLabels(organization)).toBe(true);
    expect(PriorityView.readsLabels(chosen)).toBe(false);
    expect(PriorityView.readsLabels(space)).toBe(false);
  });

  it('keeps a space’s rows when its system Priority is chosen by name', () => {
    const seeded = ServedMapping.seeded();
    const space = {
      ...seeded,
      provider: 'jira' as const,
      priority: { ...seeded.priority, field: null },
    };

    const chosen = PriorityView.withField(space, {
      id: 'priority',
      name: 'Priority',
    });

    expect(chosen.priority.rows).toEqual(space.priority.rows);
  });
});
