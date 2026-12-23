import { z } from 'zod';

import type { Task } from '#src/tasks/contracts/task.ts';
import type { BenchCapabilities } from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import type { TaskAgentNames } from '#src/tasks/services/task-agent-names/task-agent-names.ts';

const lookedUpTaskViewDetailsPropsSchema = z.object({
  agentNames: z.custom<TaskAgentNames>(),
  capabilities: z.custom<BenchCapabilities>(),
});

/** What a person is told about their tasks beyond what each task stores. */
export interface TaskViewFacts {
  /** The names of the agents the tasks run as, by agent id. */
  agentNames: ReadonlyMap<string, string>;
  /** The ids of the queued agent tasks whose bench's daemon does not report that it runs agents. */
  waitingForBench: ReadonlySet<string>;
}

export interface TaskViewDetails {
  of(props: {
    ownerUserId: string;
    tasks: readonly (Task | null)[];
  }): Promise<TaskViewFacts>;
}

export class LookedUpTaskViewDetails implements TaskViewDetails {
  private readonly agentNames: TaskAgentNames;
  private readonly capabilities: BenchCapabilities;

  constructor(props: z.input<typeof lookedUpTaskViewDetailsPropsSchema>) {
    const parsed = lookedUpTaskViewDetailsPropsSchema.parse(props);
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
    const benchIds = [...new Set(queued.map(({ benchId }) => benchId))];
    const reports = await Promise.all(
      benchIds.map(async (benchId) => ({
        benchId,
        ...(await this.capabilities.of({ benchId })),
      })),
    );
    const without = new Set(
      reports.flatMap(({ benchId, agents }) => (agents ? [] : [benchId])),
    );
    return new Set(
      queued.flatMap(({ taskId, benchId }) =>
        without.has(benchId) ? [taskId] : [],
      ),
    );
  }
}
