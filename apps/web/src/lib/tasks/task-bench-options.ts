import type { TaskBench } from '#lib/api/tasks/task-contracts.ts';
import type { TaskBenchChoices } from '#lib/tasks/task-bench-choices.ts';
import { TaskWording } from '#lib/tasks/task-wording.ts';

/** One bench in a Research or Follow up box's list: whether it can be chosen, and why not when it can't. */
export interface TaskBenchOption {
  benchId: string;
  label: string;
  refusal: string | null;
}

/** The benches a task can be sent to, as the boxes list them. */
export class TaskBenchOptions {
  static of(choices: TaskBenchChoices | null): TaskBenchOption[] {
    if (choices === null) return [];
    return choices.benches.map((bench) => TaskBenchOptions.option(bench));
  }

  /**
   * The bench a box starts on: the one asked for when it can run tasks, otherwise the default
   * bench when it can, otherwise none, so the person must choose.
   */
  static preset(props: {
    choices: TaskBenchChoices | null;
    preferred?: string | null;
  }): string {
    const usable = new Set(
      TaskBenchOptions.of(props.choices)
        .filter(({ refusal }) => refusal === null)
        .map(({ benchId }) => benchId),
    );
    const candidates = [props.preferred, props.choices?.defaultBenchId];
    return candidates.find((id) => id != null && usable.has(id)) ?? '';
  }

  private static option(bench: TaskBench): TaskBenchOption {
    const refusal = TaskWording.benchRefusal(bench);
    return {
      benchId: bench.benchId,
      label: refusal === null ? bench.name : `${bench.name}: ${refusal}`,
      refusal,
    };
  }
}
