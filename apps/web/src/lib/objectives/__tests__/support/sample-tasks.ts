import type { EpicTask, EpicObjective } from '#lib/api/objectives-contracts.ts';

type Stage = EpicTask['stage'];

/** Tickets and ticket counts as Mission Control sends them, numbered so a test can tell them apart. */
export class SampleTasks {
  static ticket(id: number, stage: Stage): EpicTask {
    return {
      id: `I_${String(id)}`,
      title: `Ticket ${String(id)}`,
      url: `https://github.com/acme-labs/api/issues/${String(id)}`,
      state: stage === 'done' || stage === 'wont_do' ? 'closed' : 'open',
      statusName: stage,
      stage,
      assignees: id % 2 === 0 ? ['ada', 'grace'] : [],
    };
  }

  /** The list an epic carries: the tickets Mission Control listed, and how many the tracker holds in all. */
  static list(items: EpicTask[], total = items.length): EpicObjective['tasks'] {
    return { items, total, urls: [] };
  }

  static progress(counts: {
    done: number;
    review?: number;
    doing?: number;
    total: number;
  }): EpicObjective['progress'] {
    return { source: 'tracker', review: 0, doing: 0, ...counts };
  }
}
