import type { ThreadSummary } from '#lib/api/tasks/task-contracts.ts';
import type { TaskBenchChoices } from '#lib/tasks/task-bench-choices.ts';

/** What an objective's Research section shows: the threads linked to it and the benches a new question can go to. */
export interface ObjectiveResearchState {
  /** Newest first. `null` when Mission Control didn't send them, so the section can say so. */
  threads: ThreadSummary[] | null;
  /** `null` when Mission Control didn't send the benches. */
  benches: TaskBenchChoices | null;
}
