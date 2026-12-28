import type { NewResearchThread, NewTask } from '#src/tasks/contracts/task.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { otherWorkspaceId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';

/** The people and benches in the task tests: Ada owns two benches, and Grace owns one. */
export const taskIds = {
  ada: '00000000-0000-4000-8000-0000000000e0',
  grace: '00000000-0000-4000-8000-0000000000e1',
  deskBench: '00000000-0000-4000-8000-0000000000f1',
  spareBench: '00000000-0000-4000-8000-0000000000f2',
  graceBench: '00000000-0000-4000-8000-0000000000f3',
  otherWorkspace: otherWorkspaceId,
} as const;

/** Where the tests' rows are, unless a test says otherwise. */
export const founding = { workspaceId: foundingWorkspaceId } as const;

export const foundingDesk = { ...founding, benchId: taskIds.deskBench };

/** Whose each bench is, as the bench's service account records. */
export const taskBenchOwners: ReadonlyMap<string, string> = new Map([
  [taskIds.deskBench, taskIds.ada],
  [taskIds.spareBench, taskIds.ada],
  [taskIds.graceBench, taskIds.grace],
]);

/** Where the task tests start counting time. */
export const taskEpoch = new Date('2026-03-01T10:00:00.000Z');

/** Builds the records the task tests queue. */
export class TaskFixtures {
  /** A moment `seconds` after the epoch. */
  static after(seconds: number): Date {
    return new Date(taskEpoch.getTime() + seconds * 1000);
  }

  static thread(changes: Partial<NewResearchThread> = {}): NewResearchThread {
    return {
      workspaceId: foundingWorkspaceId,
      ownerUserId: taskIds.ada,
      title: 'Which queue suits a long run?',
      scopeKind: null,
      scopeId: null,
      ticketRef: null,
      repository: null,
      ...changes,
    };
  }

  static task(threadId: string, changes: Partial<NewTask> = {}): NewTask {
    return {
      workspaceId: foundingWorkspaceId,
      threadId,
      parentTaskId: null,
      origin: 'new',
      ownerUserId: taskIds.ada,
      benchId: taskIds.deskBench,
      benchName: 'desk-bench',
      agentId: null,
      kind: 'research',
      question: 'Which queue suits a long run?',
      repository: null,
      links: {},
      queuedAt: taskEpoch,
      ...changes,
    };
  }
}
