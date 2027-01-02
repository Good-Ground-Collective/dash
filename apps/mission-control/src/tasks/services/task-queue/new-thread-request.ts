import type { TaskNetwork } from '#src/tasks/definitions/task-network/task-network.ts';
import type { TaskKind } from '#src/tasks/definitions/task-states/task-states.ts';

/** What a person asks to start a thread with, as `TaskQueue.create` reads it. */
export interface NewThreadRequest {
  userId: string;
  workspaceId: string;
  kind?: TaskKind | undefined;
  question: string;
  benchId?: string | undefined;
  objectiveId?: string | undefined;
  agentId?: string | undefined;
  network?: TaskNetwork | undefined;
  title?: string | undefined;
  repository?: string | undefined;
  preparationObjectiveId?: string | undefined;
}
