import { z } from 'zod';

import { taskObjectives } from '#src/tasks/__tests__/support/in-memory-objective-links.ts';
import { HeldTaskObjectives } from '#src/tasks/__tests__/support/missions/held-task-objectives.ts';
import {
  type HarnessGithubConnection,
  HarnessGithubConnections,
} from '#src/tasks/__tests__/support/preparation-starts/harness-github-connections.ts';
import {
  type TasksHttpAnswer,
  TasksHarness,
} from '#src/tasks/__tests__/support/tasks-harness.ts';
import type { PreparationStartBody } from '#src/tasks/missions/contracts/preparation-start-routes.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const preparationStartHarnessPropsSchema = z.object({
  harness: z.custom<TasksHarness>(),
  deskId: z.uuid(),
  agentId: z.uuid(),
});

/**
 * The tasks harness with Ada's desk bench reporting chat, an agent of hers assigned to it, and
 * objectives to prepare: an epic of `acme/app`, and an initiative whose open epics are in
 * `acme/api` and `acme/web`.
 */
export class PreparationStartHarness {
  readonly harness: TasksHarness;
  readonly deskId: string;
  readonly agentId: string;

  private constructor(
    props: z.input<typeof preparationStartHarnessPropsSchema>,
  ) {
    const parsed = preparationStartHarnessPropsSchema.parse(props);
    this.harness = parsed.harness;
    this.deskId = parsed.deskId;
    this.agentId = parsed.agentId;
  }

  /** Asks as `cookie`, the owner unless said otherwise, to prepare the objective. */
  prepare(
    changes: Partial<PreparationStartBody> = {},
    objectiveId: string = taskObjectives.githubEpic,
    cookie?: string | null,
  ): Promise<TasksHttpAnswer> {
    return this.harness.request({
      method: 'POST',
      url: `/objectives/${objectiveId}/mission/prepare`,
      payload: { agentId: this.agentId, ...changes },
      cookie,
    });
  }

  async threadCount(): Promise<number> {
    const { world } = this.harness;
    return (await world.threads.list({ workspaceId: foundingWorkspaceId }))
      .length;
  }

  /** Gives the workspace a GitHub connection, as `HarnessGithubConnections.save` does. */
  async connect(connection: HarnessGithubConnection): Promise<void> {
    await HarnessGithubConnections.save(this.harness, connection);
  }

  static async start(): Promise<PreparationStartHarness> {
    const harness = await TasksHarness.start();
    const deskId = await harness.pairBench({ benchId: 'desk' });
    await harness.reportChat(deskId);
    const agentId = harness.agents.add({
      benchIds: [deskId],
      defaultBenchId: deskId,
    });
    HeldTaskObjectives.into(harness.holdings);
    return new PreparationStartHarness({ harness, deskId, agentId });
  }
}
