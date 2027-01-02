import type { NewTask, Task } from '#src/tasks/contracts/task.ts';

/** What the next task of a preparation chat prepares. */
export class PreparationSuccession {
  /** The retried task's objective while its retry runs as an agent, because only an agent prepares an objective. */
  static forRetry(props: {
    failed: Task;
    agentId: string | null;
  }): Pick<NewTask, 'preparationObjectiveId'> {
    return props.agentId === null
      ? {}
      : {
          preparationObjectiveId:
            props.failed.preparationObjectiveId ?? undefined,
        };
  }
}
