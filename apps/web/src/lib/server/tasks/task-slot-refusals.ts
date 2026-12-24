import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type { TaskBenchSettingsChange } from '#lib/api/tasks/task-contracts.ts';
import { TaskWording } from '#lib/tasks/task-wording.ts';

/** One refused value of a validation message: the bench's place in the save, and what was wrong. */
const slotIssue = /^body\/benches\/(?<index>\d+)\/maxSlots (?<reason>.+)$/u;

/** Why the slots a save asked for were refused, by bench id. */
export class TaskSlotRefusals {
  /**
   * The refusal of each bench whose posted slots are not a number, which Dash makes itself
   * as there is nothing to send. `benchIds` are as posted, and `issues` the form's.
   */
  static unreadable(props: {
    issues: readonly { path: readonly PropertyKey[] }[];
    benchIds: readonly unknown[];
  }): Record<string, string> {
    const { issues, benchIds } = props;
    const refusals = benchIds.flatMap((benchId, index) =>
      issues.some(({ path }) => path[0] === 'maxSlots' && path[1] === index)
        ? [[String(benchId), TaskWording.slotsNotANumber()] as const]
        : [],
    );
    return Object.fromEntries(refusals);
  }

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
