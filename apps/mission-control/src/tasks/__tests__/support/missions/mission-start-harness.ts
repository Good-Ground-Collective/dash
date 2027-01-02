import { expect } from 'vitest';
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
import { ProposedMissionFixtures } from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import type { MissionStartBody } from '#src/tasks/missions/contracts/mission-start-routes.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const missionStartHarnessPropsSchema = z.object({
  harness: z.custom<TasksHarness>(),
  deskId: z.uuid(),
  agentId: z.uuid(),
});

/**
 * The tasks harness with Ada's desk bench reporting chat, an agent of hers assigned to it, and
 * the objectives `HeldTaskObjectives` holds.
 */
export class MissionStartHarness {
  readonly harness: TasksHarness;
  readonly deskId: string;
  readonly agentId: string;

  private constructor(props: z.input<typeof missionStartHarnessPropsSchema>) {
    const parsed = missionStartHarnessPropsSchema.parse(props);
    this.harness = parsed.harness;
    this.deskId = parsed.deskId;
    this.agentId = parsed.agentId;
  }

  /** Asks as `cookie`, the owner unless said otherwise, to start a mission with one ticket in flight. */
  begin(
    changes: Partial<MissionStartBody> = {},
    objectiveId: string = taskObjectives.githubEpic,
    cookie?: string | null,
  ): Promise<TasksHttpAnswer> {
    return this.harness.request({
      method: 'POST',
      url: `/objectives/${objectiveId}/mission/start`,
      payload: {
        agentId: this.agentId,
        trustedLogins: ['octocat'],
        baseBranch: 'main',
        ticketsInFlight: 1,
        ...changes,
      },
      cookie,
    });
  }

  /** Gives the workspace a GitHub connection, as `HarnessGithubConnections.save` does. */
  async connect(connection: HarnessGithubConnection): Promise<void> {
    await HarnessGithubConnections.save(this.harness, connection);
  }

  async threadCount(): Promise<number> {
    const { world } = this.harness;
    return (await world.threads.list({ workspaceId: foundingWorkspaceId }))
      .length;
  }

  /** Has the desk bench report chat and the operating system `os`. */
  async reportDesk(os: string): Promise<void> {
    await this.harness.report({
      benchPrincipalId: this.deskId,
      payload: {
        os: { name: os, version: '1' },
        tasks: { ready: true, chat: true, personal: true },
      },
    });
  }

  /** Marks the ticket under the objective, the GitHub epic unless said otherwise, for the host. */
  markHost(objectiveId: string = taskObjectives.githubEpic): void {
    this.harness.holdings.store(objectiveId, {
      tickets: [ProposedMissionFixtures.ticket({ sandbox: 'host' })],
    });
  }

  /** Expects the start to have been refused as `expected`, with nothing stored. */
  async expectRefusal(
    answer: TasksHttpAnswer,
    expected: { statusCode: number; code: string },
  ): Promise<void> {
    expect(answer.body).toMatchObject({ code: expected.code });
    expect(answer.statusCode).toBe(expected.statusCode);
    await expect(this.threadCount()).resolves.toBe(0);
  }

  static async start(): Promise<MissionStartHarness> {
    const harness = await TasksHarness.start();
    const deskId = await harness.pairBench({ benchId: 'desk' });
    await harness.reportChat(deskId);
    const agentId = harness.agents.add({
      benchIds: [deskId],
      defaultBenchId: deskId,
    });
    HeldTaskObjectives.into(harness.holdings);
    return new MissionStartHarness({ harness, deskId, agentId });
  }
}
