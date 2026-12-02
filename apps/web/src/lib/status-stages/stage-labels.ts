import type { WorkItemStage } from '#lib/api/status-stages/status-stage-contracts.ts';

const labels = {
  todo: 'To do',
  doing: 'Doing',
  review: 'Review',
  done: 'Done',
  wont_do: 'Won’t do',
} satisfies Record<WorkItemStage, string>;

/** What Dash calls each of its five stages, in the order a piece of work moves through them. */
export class StageLabels {
  static readonly ORDER: readonly WorkItemStage[] = [
    'todo',
    'doing',
    'review',
    'done',
    'wont_do',
  ];

  static of(stage: WorkItemStage): string {
    return labels[stage];
  }
}
