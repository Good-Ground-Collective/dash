import type { z } from 'zod';

import type {
  statusCategorySchema,
  WorkItemStage,
} from '#src/contracts/work-item.ts';

/** A tracker's own grouping of statuses. Jira calls these status categories; a tracker with none passes null. */
export type StatusCategory = z.infer<typeof statusCategorySchema>;

/** A status as the tracker reports it. */
export interface TrackerStatus {
  name: string;
  category: StatusCategory | null;
}

/**
 * Decides which of Dash's six stages a tracker status belongs to. Every mapping from a tracker's
 * status to a stage goes through here.
 */
export interface StageMapping {
  stageOf(status: TrackerStatus): WorkItemStage;
}
