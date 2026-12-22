import type { TaskClient } from '#lib/api/tasks/http-tasks.ts';
import type { TaskBenchChoices } from '#lib/tasks/task-bench-choices.ts';

/** Reads the person's benches and default bench for a page's Research or Follow up box. */
export class TaskBenchChoicesReader {
  /** `null` when Mission Control didn't send them, so the page can say so instead of failing. */
  static async read(client: TaskClient): Promise<TaskBenchChoices | null> {
    try {
      const [benches, defaultBenchId] = await Promise.all([
        client.benches(),
        client.defaultBenchId(),
      ]);
      return { benches, defaultBenchId };
    } catch (error) {
      console.warn(
        `Mission Control did not send the task benches: ${String(error)}`,
      );
      return null;
    }
  }
}
