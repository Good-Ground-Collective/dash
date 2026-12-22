import type { TaskClient } from '#lib/api/tasks/http-tasks.ts';
import type { ThreadSummary } from '#lib/api/tasks/task-contracts.ts';
import type { ObjectiveResearchState } from '#lib/tasks/objective-research-state.ts';
import { TaskBenchChoicesReader } from '#lib/server/tasks/task-bench-choices-reader.ts';

/** Reads the research linked to an objective for its page. A failed read never fails the page. */
export class ObjectiveResearchReader {
  static async read(props: {
    client: TaskClient;
    objectiveId: string;
  }): Promise<ObjectiveResearchState> {
    const [threads, benches] = await Promise.all([
      ObjectiveResearchReader.threads(props),
      TaskBenchChoicesReader.read(props.client),
    ]);
    return { threads, benches };
  }

  private static async threads(props: {
    client: TaskClient;
    objectiveId: string;
  }): Promise<ThreadSummary[] | null> {
    try {
      return await props.client.objectiveThreads({
        objectiveId: props.objectiveId,
      });
    } catch (error) {
      console.warn(
        `Mission Control did not send the research over ${props.objectiveId}: ${String(error)}`,
      );
      return null;
    }
  }
}
