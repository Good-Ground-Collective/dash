import type { TaskBenchChoices } from '#lib/tasks/task-bench-choices.ts';

/** Which benches are up, as Mission Control judges them for the person's tasks. */
export class TaskBenchPresence {
  /**
   * Whether the bench is online. A bench Dash has no word on, or no benches at all, reads as
   * online, so a page never claims a task is waiting for a bench it knows nothing about.
   */
  static isOnline(props: {
    choices: TaskBenchChoices | null;
    benchId: string | null;
  }): boolean {
    if (props.choices === null || props.benchId === null) return true;
    const bench = props.choices.benches.find(
      (candidate) => candidate.benchId === props.benchId,
    );
    return bench?.online ?? true;
  }
}
