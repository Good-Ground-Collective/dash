import type { Installation } from '@dash/integrations-core';
import { z } from 'zod';

import { taskObjectives } from '#src/tasks/__tests__/support/in-memory-objective-links.ts';
import {
  type TasksHttpAnswer,
  TasksHarness,
} from '#src/tasks/__tests__/support/tasks-harness.ts';
import { ProposedMissionFixtures } from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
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

  /** Gives the workspace, the founding one unless said otherwise, a GitHub connection listing `repositories`. */
  async connect(props: {
    installationId: string;
    repositories: { fullName: string; archived?: boolean }[];
    suspended?: boolean;
    workspaceId?: string;
  }): Promise<void> {
    const installation: Installation = {
      provider: 'github',
      externalId: props.installationId,
      url: 'https://github.com/settings/installations/1',
      account: {
        provider: 'github',
        externalId: props.installationId,
        url: 'https://github.com/acme',
        login: 'acme',
        kind: 'organization',
      },
      repositorySelection: 'all',
      suspended: props.suspended ?? false,
      repositories: props.repositories.map((repository) => ({
        provider: 'github',
        externalId: repository.fullName,
        url: `https://github.com/${repository.fullName}`,
        fullName: repository.fullName,
        defaultBranch: 'main',
        archived: repository.archived ?? false,
      })),
    };
    await this.harness.connections.saveOwned({
      provider: 'github',
      workspaceId: props.workspaceId ?? foundingWorkspaceId,
      connectedBy: this.harness.ownerId(),
      installation,
    });
  }

  static async start(): Promise<PreparationStartHarness> {
    const harness = await TasksHarness.start();
    const deskId = await harness.pairBench({ benchId: 'desk' });
    await harness.reportChat(deskId);
    const agentId = harness.agents.add({
      benchIds: [deskId],
      defaultBenchId: deskId,
    });
    PreparationStartHarness.holdObjectives(harness);
    return new PreparationStartHarness({ harness, deskId, agentId });
  }

  private static holdObjectives(harness: TasksHarness): void {
    const { holdings } = harness;
    holdings.store(taskObjectives.githubEpic, {
      url: 'https://github.com/acme/app/issues/12',
    });
    holdings.store(taskObjectives.initiative, {
      level: 'initiative',
      url: 'https://github.com/orgs/acme/projects/2',
      epics: [
        ProposedMissionFixtures.epic({
          url: 'https://github.com/acme/web/issues/1',
        }),
        ProposedMissionFixtures.epic({
          nodeId: 'E2',
          url: 'https://github.com/acme/api/issues/2',
        }),
      ],
    });
    holdings.store(taskObjectives.jiraEpic, {
      provider: 'jira',
      url: 'https://acme.atlassian.net/browse/APP-7',
    });
    holdings.store(taskObjectives.pullRequest, {
      url: 'https://github.com/acme/app/pull/3',
    });
  }
}
