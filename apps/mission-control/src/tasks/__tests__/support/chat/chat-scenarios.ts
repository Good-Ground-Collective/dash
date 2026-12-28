import type { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Chats the owner's route tests start from. */
export class ChatScenarios {
  /** The owner starts a chat on the bench, whose daemon reports chat, and answers its id. */
  static async started(
    harness: TasksHarness,
    benchId: string,
  ): Promise<string> {
    await harness.reportChat(benchId);
    const answer = await harness.request({
      method: 'POST',
      url: '/api/tasks',
      payload: { kind: 'chat', question: 'Can you look?', benchId },
    });
    return harness.createdTaskId(answer);
  }

  /** The owner starts a chat and the bench takes it. */
  static async held(
    harness: TasksHarness,
    benchId: string,
  ): Promise<{ taskId: string; claimId: string }> {
    const taskId = await ChatScenarios.started(harness, benchId);
    const claimed = await harness.world.tasks.claim({
      workspaceId: foundingWorkspaceId,
      benchId,
      taskId,
      now: new Date(),
    });
    if (claimed.kind !== 'claimed' || claimed.task.claimId === null) {
      throw new TypeError(`The claim came to ${claimed.kind}`);
    }
    return { taskId, claimId: claimed.task.claimId };
  }

  /** The messages of the chat that its bench has not acknowledged. */
  static pending(harness: TasksHarness, taskId: string) {
    return harness.world.chatMessages.pending({
      workspaceId: foundingWorkspaceId,
      taskId,
    });
  }

  /** The bench takes the owner's chat and runs it in the session, and answers its id. */
  static async running(
    harness: TasksHarness,
    benchId: string,
    sessionId: string,
  ): Promise<string> {
    const { taskId, claimId } = await ChatScenarios.held(harness, benchId);
    await harness.world.tasks.applyUpdate({
      workspaceId: foundingWorkspaceId,
      taskId,
      claimId,
      state: 'running',
      sessionId,
      now: new Date(),
    });
    return taskId;
  }
}
