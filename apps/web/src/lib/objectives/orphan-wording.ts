import type {
  OrphanedObjective,
  OrphanResolved,
} from '#lib/api/objectives-contracts.ts';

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

  /** What Home says after a move that left fields behind, because the target's tracker already sets them. */
  static moved(dropped: OrphanResolved['droppedFields']): string {
    const names = {
      priority: 'priority',
      dueDate: 'due date',
      manualProgress: 'progress',
    } as const;
    const words = dropped.map((field) => names[field]);
    const list =
      words.length > 1
        ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
        : (words[0] ?? '');
    return `Moved. Its tracker already sets the ${list}, so Dash didn’t carry that over.`;
  }
}
