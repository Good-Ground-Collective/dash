import { z } from 'zod';

import type { Task } from '#src/tasks/contracts/task.ts';
import type { BenchCapabilities } from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import type { TaskAgentNames } from '#src/tasks/services/task-agent-names/task-agent-names.ts';
import type { TaskViewFacts } from '#src/tasks/services/task-view-facts-lookup/task-view-facts.ts';

const combinedTaskViewFactsLookupPropsSchema = z.object({
  agentNames: z.custom<TaskAgentNames>(),
  capabilities: z.custom<BenchCapabilities>(),
});

export interface TaskViewFactsLookup {
  of(props: {
    ownerUserId: string;
    tasks: readonly (Task | null)[];
  }): Promise<TaskViewFacts>;
}

export class CombinedTaskViewFactsLookup implements TaskViewFactsLookup {
  private readonly agentNames: TaskAgentNames;
  private readonly capabilities: BenchCapabilities;

  constructor(props: z.input<typeof combinedTaskViewFactsLookupPropsSchema>) {
    const parsed = combinedTaskViewFactsLookupPropsSchema.parse(props);
    this.agentNames = parsed.agentNames;
    this.capabilities = parsed.capabilities;
  }

  async of(props: {
    ownerUserId: string;
    tasks: readonly (Task | null)[];
  }): Promise<TaskViewFacts> {
    const [agentNames, waitingForBench] = await Promise.all([
      this.agentNames.of(props),
      this.waitingForBench(props.tasks),
    ]);
    return { agentNames, waitingForBench };
  }

  private async waitingForBench(
    tasks: readonly (Task | null)[],
  ): Promise<ReadonlySet<string>> {
    const queued = tasks.flatMap((task) =>
      task?.state === 'queued' && task.agentId !== null && task.benchId !== null
        ? [{ taskId: task.id, benchId: task.benchId }]
        : [],
    );

    const without = await this.benchesWithoutAgents(
      new Set(queued.map(({ benchId }) => benchId)),
    );

    return new Set(
      queued.flatMap(({ taskId, benchId }) =>
        without.has(benchId) ? [taskId] : [],
      ),
    );
  }

  private async benchesWithoutAgents(
    benchIds: ReadonlySet<string>,
  ): Promise<ReadonlySet<string>> {
    const reports = await Promise.all(
      [...benchIds].map(async (benchId) => ({
        benchId,
        ...(await this.capabilities.of({ benchId })),
      })),
    );
    return new Set(
      reports.flatMap(({ benchId, agents }) => (agents ? [] : [benchId])),
    );
  }
}
