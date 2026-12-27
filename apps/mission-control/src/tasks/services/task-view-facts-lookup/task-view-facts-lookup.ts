import { z } from 'zod';

import type { Task } from '#src/tasks/contracts/task.ts';
import type { ClaudeTokenWaits } from '#src/tasks/services/claude-token-waits/claude-token-waits.ts';
import type { BenchCapabilities } from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import type { ReportedCapabilities } from '#src/tasks/services/bench-capabilities/reported-capabilities.ts';
import type { TaskAgentNames } from '#src/tasks/services/task-agent-names/task-agent-names.ts';
import type { TaskViewFacts } from '#src/tasks/services/task-view-facts-lookup/task-view-facts.ts';

const combinedTaskViewFactsLookupPropsSchema = z.object({
  agentNames: z.custom<TaskAgentNames>(),
  capabilities: z.custom<BenchCapabilities>(),
  tokenWaits: z.custom<ClaudeTokenWaits>(),
});

export interface TaskViewFactsLookup {
  /** What the tasks' views say beyond their rows. Agents are named from each task's workspace. */
  of(props: { tasks: readonly (Task | null)[] }): Promise<TaskViewFacts>;
}

export class CombinedTaskViewFactsLookup implements TaskViewFactsLookup {
  private readonly agentNames: TaskAgentNames;
  private readonly capabilities: BenchCapabilities;
  private readonly tokenWaits: ClaudeTokenWaits;

  constructor(props: z.input<typeof combinedTaskViewFactsLookupPropsSchema>) {
    const parsed = combinedTaskViewFactsLookupPropsSchema.parse(props);
    this.agentNames = parsed.agentNames;
    this.capabilities = parsed.capabilities;
    this.tokenWaits = parsed.tokenWaits;
  }

  async of(props: { tasks: readonly (Task | null)[] }): Promise<TaskViewFacts> {
    const [agentNames, waitingForBench, waitingForClaudeToken] =
      await Promise.all([
        this.agentNames.of(props),
        this.waitingForBench(props.tasks),
        this.tokenWaits.among(props.tasks),
      ]);
    return { agentNames, waitingForBench, waitingForClaudeToken };
  }

  private async waitingForBench(
    tasks: readonly (Task | null)[],
  ): Promise<ReadonlySet<string>> {
    const queued = tasks.flatMap((task) =>
      task?.state === 'queued' && task.benchId !== null
        ? [
            {
              taskId: task.id,
              benchId: task.benchId,
              needs: CombinedTaskViewFactsLookup.needsOf(task),
            },
          ]
        : [],
    );

    const reported = await this.reportedBy(
      new Set(queued.map(({ benchId }) => benchId)),
    );

    return new Set(
      queued.flatMap(({ taskId, benchId, needs }) =>
        needs.every((need) => reported.get(benchId)?.[need] === true)
          ? []
          : [taskId],
      ),
    );
  }

  private async reportedBy(
    benchIds: ReadonlySet<string>,
  ): Promise<ReadonlyMap<string, ReportedCapabilities>> {
    const reports = await Promise.all(
      [...benchIds].map(
        async (benchId) =>
          [benchId, await this.capabilities.of({ benchId })] as const,
      ),
    );
    return new Map(reports);
  }

  private static needsOf(task: Task): (keyof ReportedCapabilities)[] {
    const work = task.agentId === null ? 'personal' : 'agents';
    return task.kind === 'chat' ? ['chat', work] : [work];
  }
}
