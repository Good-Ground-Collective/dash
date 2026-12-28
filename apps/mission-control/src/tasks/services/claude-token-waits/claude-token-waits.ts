import { z } from 'zod';

import type { ClaudeTokenSelection } from '#src/agent-profiles/services/claude-token-selection/claude-token-selection.ts';
import type { Task } from '#src/tasks/contracts/task.ts';

const selectionClaudeTokenWaitsPropsSchema = z.object({
  selection:
    z.custom<
      Pick<ClaudeTokenSelection, 'agentsWithUsableToken' | 'ownUsable'>
    >(),
});

/** Which queued tasks cannot start because the person who started them has no Claude token to run them on: none lent to the task's agent, or none of their own for a task with no agent. */
export interface ClaudeTokenWaits {
  /** The ids of those among `tasks`. */
  among(tasks: readonly (Task | null)[]): Promise<ReadonlySet<string>>;
}

export class SelectionClaudeTokenWaits implements ClaudeTokenWaits {
  private readonly selection: Pick<
    ClaudeTokenSelection,
    'agentsWithUsableToken' | 'ownUsable'
  >;

  constructor(props: z.input<typeof selectionClaudeTokenWaitsPropsSchema>) {
    this.selection =
      selectionClaudeTokenWaitsPropsSchema.parse(props).selection;
  }

  async among(tasks: readonly (Task | null)[]): Promise<ReadonlySet<string>> {
    const queued = tasks.flatMap((task) =>
      task?.state === 'queued' ? [task] : [],
    );
    const now = new Date();

    const waiting = await Promise.all([
      this.amongAgentTasks(queued, now),
      this.amongPersonalTasks(queued, now),
    ]);

    return new Set(waiting.flat());
  }

  private async amongAgentTasks(
    queued: readonly Task[],
    now: Date,
  ): Promise<string[]> {
    const agentTasks = queued.flatMap((task) =>
      task.agentId === null
        ? []
        : [
            {
              taskId: task.id,
              agentId: task.agentId,
              starterUserId: task.ownerUserId,
              workspaceId: task.workspaceId,
            },
          ],
    );
    const askers = new Map(
      agentTasks.map(({ workspaceId, starterUserId }) => [
        `${workspaceId}:${starterUserId}`,
        { workspaceId, starterUserId },
      ]),
    );

    const waiting = await Promise.all(
      [...askers.values()].map(async ({ workspaceId, starterUserId }) => {
        const started = agentTasks.filter(
          (task) =>
            task.workspaceId === workspaceId &&
            task.starterUserId === starterUserId,
        );
        const supplied = await this.selection.agentsWithUsableToken({
          workspaceId,
          agentProfileIds: [...new Set(started.map(({ agentId }) => agentId))],
          starterUserId,
          now,
        });
        return started.flatMap(({ taskId, agentId }) =>
          supplied.has(agentId) ? [] : [taskId],
        );
      }),
    );

    return waiting.flat();
  }

  private async amongPersonalTasks(
    queued: readonly Task[],
    now: Date,
  ): Promise<string[]> {
    const personal = queued.filter((task) => task.agentId === null);
    const workspaceIds = new Set(
      personal.map(({ workspaceId }) => workspaceId),
    );

    const waiting = await Promise.all(
      [...workspaceIds].map(async (workspaceId) => {
        const queuedThere = personal.filter(
          (task) => task.workspaceId === workspaceId,
        );
        const supplied = await this.selection.ownUsable({
          starterUserIds: [
            ...new Set(queuedThere.map(({ ownerUserId }) => ownerUserId)),
          ],
          workspaceId,
          now,
        });
        return queuedThere.flatMap(({ id, ownerUserId }) =>
          supplied.has(ownerUserId) ? [] : [id],
        );
      }),
    );

    return waiting.flat();
  }
}
