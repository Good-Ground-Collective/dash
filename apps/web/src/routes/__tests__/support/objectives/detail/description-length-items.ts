import type { StubObjective } from '#support/objectives/stub-objective-types.ts';

/** Two epics whose descriptions sit at the edge of the six-line clamp: one that fills it exactly and one that runs a line over. */
export class DescriptionLengthItems {
  static epics(): StubObjective[] {
    return [
      DescriptionLengthItems.epic('E_exact', 'Exactly six lines', 31),
      DescriptionLengthItems.epic('E_longlist', 'Longer than six lines', 32),
    ];
  }

  private static epic(id: string, title: string, issue: number): StubObjective {
    return {
      id,
      title,
      url: `https://github.com/acme-labs/api/issues/${String(issue)}`,
      closed: false,
      priority: null,
      dueDate: null,
      progress: null,
      update: null,
      next: null,
      hints: [],
    };
  }
}
