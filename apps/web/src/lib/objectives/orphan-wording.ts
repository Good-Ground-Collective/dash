import type { OrphanedObjective } from '#lib/api/objectives-contracts.ts';

/** The words an orphaned objective's row shows. */
export class OrphanWording {
  static title(orphan: OrphanedObjective): string {
    return orphan.title ?? 'An objective';
  }

  /** What the overlay still holds, one phrase each, in the order the overlay menu lists them. */
  static held(orphan: OrphanedObjective): string[] {
    const { parked, priority, dueDate, manualProgress } = orphan.overlay;
    return [
      ...(parked ? ['Parked'] : []),
      ...(priority === null ? [] : [`Priority ${priority}`]),
      ...(dueDate === null ? [] : [`Due ${dueDate}`]),
      ...(manualProgress === null ? [] : [`Progress ${manualProgress}%`]),
    ];
  }
}
