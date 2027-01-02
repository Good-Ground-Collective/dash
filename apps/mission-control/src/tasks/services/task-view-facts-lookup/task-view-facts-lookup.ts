import { z } from 'zod';

import { macOperatingSystem } from '#src/benches/definitions/bench-operating-system/bench-operating-system.ts';
import {
  type ChatSettingsSupport,
  ReportedChatSettingsSupport,
} from '#src/tasks/chat/services/chat-settings-support/chat-settings-support.ts';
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

  /** Whether the task's bench takes chat settings, as `ChatSettingsSupport` decides. */
  takesChatSettings(props: { task: Task }): Promise<boolean>;
}

export class CombinedTaskViewFactsLookup implements TaskViewFactsLookup {
  private readonly agentNames: TaskAgentNames;
  private readonly capabilities: BenchCapabilities;
  private readonly tokenWaits: ClaudeTokenWaits;
  private readonly chatSettings: ChatSettingsSupport;

  constructor(props: z.input<typeof combinedTaskViewFactsLookupPropsSchema>) {
    const parsed = combinedTaskViewFactsLookupPropsSchema.parse(props);
    this.agentNames = parsed.agentNames;
    this.capabilities = parsed.capabilities;
    this.tokenWaits = parsed.tokenWaits;
    this.chatSettings = new ReportedChatSettingsSupport(parsed);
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

  async takesChatSettings(props: { task: Task }): Promise<boolean> {
    return this.chatSettings.supportedByBenchOf(props.task);
  }

  private async waitingForBench(
    tasks: readonly (Task | null)[],
  ): Promise<ReadonlySet<string>> {
    const queued = tasks.flatMap((task) =>
      task?.state === 'queued' && task.benchId !== null
        ? [{ task, benchId: task.benchId }]
        : [],
    );

    const reported = await this.reportedBy(
      new Set(queued.map(({ benchId }) => benchId)),
    );

    return new Set(
      queued.flatMap(({ task, benchId }) =>
        CombinedTaskViewFactsLookup.runs(reported.get(benchId), task)
          ? []
          : [task.id],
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

  /** Whether the bench, as it last reported, can run the task. */
  private static runs(
    reported: ReportedCapabilities | undefined,
    task: Task,
  ): boolean {
    if (reported === undefined) {
      return false;
    }
    const runsWork =
      task.agentId === null ? reported.personal : reported.agents;
    const runsKind = task.kind !== 'chat' || reported.chat;
    const runsSandbox =
      task.mission?.settings.sandbox !== 'host' ||
      reported.os === macOperatingSystem;
    return runsWork && runsKind && runsSandbox;
  }
}
