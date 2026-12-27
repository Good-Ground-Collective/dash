import type { WorkItemStage } from '#lib/api/tracker-mappings/tracker-mapping-contracts.ts';

const labels = {
  todo: 'To do',
  doing: 'Doing',
  review: 'Review',
  verification: 'Verification',
  done: 'Done',
  wont_do: 'Won’t do',
} satisfies Record<WorkItemStage, string>;

/** What Dash calls each of its six stages. */
export class StageLabels {
  static of(stage: WorkItemStage): string {
    return labels[stage];
  }
}
