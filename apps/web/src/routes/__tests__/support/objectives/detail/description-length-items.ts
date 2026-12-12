import type { StubObjective } from '#support/objectives/stub-objective-types.ts';

/** Epics whose descriptions sit at the edge of the six-line clamp: one that fills it exactly, one that runs a line over, and two whose lines wrap so the clamp must count rendered lines rather than blocks. */
export class DescriptionLengthItems {
  static epics(): StubObjective[] {
    return [
      DescriptionLengthItems.epic('E_exact', 'Exactly six lines', 31),
      DescriptionLengthItems.epic('E_longlist', 'Longer than six lines', 32),
      DescriptionLengthItems.epic('E_bullets', 'Long wrapped bullets', 33),
      DescriptionLengthItems.epic('E_wrapped', 'Long wrapped paragraph', 34),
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
      progress: { done: 1, total: 2 },
      update: null,
      next: null,
      hints: [],
    };
  }
}
