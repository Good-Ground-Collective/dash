import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type { TaskBenchSettingsChange } from '#lib/api/tasks/task-contracts.ts';

/** One refused value of a validation message: the bench's place in the save, and what was wrong. */
const slotIssue = /^body\/benches\/(?<index>\d+)\/maxSlots (?<reason>.+)$/u;

/** Mission Control's refusal of the slots a save asked for. */
export class TaskSlotRefusals {
  /**
   * Mission Control's words for each bench whose slots it refused, by bench id, without the request
   * path it prefixes them with. Empty for any other failure.
   */
  static of(props: {
    error: unknown;
    sent: readonly TaskBenchSettingsChange[];
  }): Record<string, string> {
    const { error, sent } = props;
    if (
      !(error instanceof MissionControlError) ||
      error.code !== 'FST_ERR_VALIDATION'
    ) {
      return {};
    }

    const refusals = error.message.split(/, (?=body\/)/u).flatMap((issue) => {
      const { index, reason } = slotIssue.exec(issue)?.groups ?? {};
      const bench = sent[Number(index)];
      return bench === undefined || reason === undefined
        ? []
        : [[bench.benchId, reason] as const];
    });
    return Object.fromEntries(refusals);
  }
}
