import { z } from 'zod';

import type { ClaudeTokenSelection } from '#src/agent-profiles/services/claude-token-selection/claude-token-selection.ts';
import type { Task } from '#src/tasks/contracts/task.ts';

const selectionClaudeTokenWaitsPropsSchema = z.object({
  selection: z.custom<Pick<ClaudeTokenSelection, 'agentsWithUsableToken'>>(),
});

/** Which queued tasks cannot start because their agent has no Claude token to run on. */
export interface ClaudeTokenWaits {
  /** The ids of those among `tasks`. A task with no agent never waits for a token. */
  among(tasks: readonly (Task | null)[]): Promise<ReadonlySet<string>>;
}

export class SelectionClaudeTokenWaits implements ClaudeTokenWaits {
  private readonly selection: Pick<
    ClaudeTokenSelection,
    'agentsWithUsableToken'
  >;

  constructor(props: z.input<typeof selectionClaudeTokenWaitsPropsSchema>) {
    this.selection =
      selectionClaudeTokenWaitsPropsSchema.parse(props).selection;
  }

  async among(tasks: readonly (Task | null)[]): Promise<ReadonlySet<string>> {
    const queued = tasks.flatMap((task) =>
      task?.state === 'queued' && task.agentId !== null
        ? [{ taskId: task.id, agentId: task.agentId }]
        : [],
    );
    if (queued.length === 0) {
      return new Set();
    }

    const supplied = await this.selection.agentsWithUsableToken({
      agentProfileIds: [...new Set(queued.map(({ agentId }) => agentId))],
      now: new Date(),
    });

    return new Set(
      queued.flatMap(({ taskId, agentId }) =>
        supplied.has(agentId) ? [] : [taskId],
      ),
    );
  }
}
