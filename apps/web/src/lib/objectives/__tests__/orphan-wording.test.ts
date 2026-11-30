import { describe, expect, it } from 'vitest';
import type { OrphanedObjective } from '#lib/api/objectives-contracts.ts';
import { OrphanWording } from '#lib/objectives/orphan-wording.ts';

const orphan: OrphanedObjective = {
  id: 'PVT_gone',
  kind: 'initiative',
  title: 'Old roadmap',
  url: null,
  orphanedAt: new Date('2026-11-20T10:00:00.000Z'),
  kept: false,
  overlay: {
    parked: true,
    manualProgress: 30,
    priority: 'P2',
    dueDate: '2027-01-15',
  },
};

describe('OrphanWording', () => {
  it('lists what the overlay holds', () => {
    expect(OrphanWording.held(orphan)).toEqual([
      'Parked',
      'Priority P2',
      'Due 2027-01-15',
      'Progress 30%',
    ]);
  });

  it('lists nothing for an empty overlay, and calls an unknown title an objective', () => {
    const empty: OrphanedObjective = {
      ...orphan,
      title: null,
      overlay: {
        parked: false,
        manualProgress: null,
        priority: null,
        dueDate: null,
      },
    };

    expect(OrphanWording.held(empty)).toEqual([]);
    expect(OrphanWording.title(empty)).toBe('An objective');
  });
});
