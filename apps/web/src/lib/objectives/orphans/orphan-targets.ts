import type { ObjectivesState } from '#lib/objectives/objectives-view.ts';

/** An initiative or epic an orphaned objective's settings can move to. */
export interface OrphanTarget {
  id: string;
  title: string;
  kind: 'initiative' | 'epic';
  /** The initiative an epic sits in, `null` for an initiative. */
  within: string | null;
}

export class OrphanTargets {
  /** Every initiative, each followed by its epics, in the order home lists them. */
  static from(state: ObjectivesState | null): OrphanTarget[] {
    if (state === null || state.status === 'failed') return [];
    return state.objectives.initiatives.flatMap((initiative) => [
      {
        id: initiative.id,
        title: initiative.title,
        kind: 'initiative' as const,
        within: null,
      },
      ...initiative.epics.map((epic) => ({
        id: epic.id,
        title: epic.title,
        kind: 'epic' as const,
        within: initiative.title,
      })),
    ]);
  }
}
