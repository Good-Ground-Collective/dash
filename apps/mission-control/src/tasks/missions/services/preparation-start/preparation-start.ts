import { z } from 'zod';

import type { AgentGithubGrant } from '#src/agent-profiles/contracts/agent-github-grant.ts';
import { githubFailureSchema } from '#src/agent-profiles/definitions/github-failure/github-failure.ts';
import {
  AgentGithubAppNotConnectedError,
  AgentGithubAppRefusedError,
  GithubUnreachableError,
} from '#src/agent-profiles/errors.ts';
import type { AgentGithubGrants } from '#src/agent-profiles/services/agent-github-grants/agent-github-grants.ts';
import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import { ObjectiveMissionScope } from '#src/missions/services/objective-mission-scope/objective-mission-scope.ts';
import type { TaskRequester } from '#src/tasks/contracts/task-requester.ts';
import { PreparationChatAlreadyOpenError } from '#src/tasks/errors.ts';
import type { MissionObjective } from '#src/tasks/missions/contracts/mission-objective.ts';
import type {
  PreparationChat,
  PreparationStartBody,
} from '#src/tasks/missions/contracts/preparation-start-routes.ts';
import {
  MissionScopeUnknownError,
  PreparationNeedsGithubError,
  PreparationRepositoryNotCoveredError,
  PreparationRepositoryRequiredError,
  PreparationRepositoryUnavailableError,
} from '#src/tasks/missions/errors.ts';
import type { MissionObjectives } from '#src/tasks/missions/services/mission-objectives/mission-objectives.ts';
import { objectiveRepositories } from '#src/tasks/missions/services/objective-repositories/objective-repositories.ts';
import { PreparationPrompt } from '#src/tasks/missions/services/preparation-prompt/preparation-prompt.ts';
import type { PreparationChatRepository } from '#src/tasks/repositories/preparation-chats/preparation-chat-repository.ts';
import type { TaskQueue } from '#src/tasks/services/task-queue/task-queue.ts';
import type { TaskRouting } from '#src/tasks/services/task-routing/task-routing.ts';

const storedPreparationStartPropsSchema = z.object({
  holdings: z.custom<MissionObjectives>(),
  chats: z.custom<PreparationChatRepository>(),
  connections: z.custom<Pick<ConnectionRepository, 'listOwned'>>(),
  routing: z.custom<TaskRouting>(),
  grants: z.custom<AgentGithubGrants>(),
  queue: z.custom<Pick<TaskQueue, 'create'>>(),
});

/** What the person asked to have prepared, and by whom. */
export type PreparationStartRequest = PreparationStartBody &
  TaskRequester & {
    objectiveId: string;
  };

/** The objective's preparation chat: one this request started, or one that was already open. */
export interface PreparationStartResult {
  kind: 'started' | 'already_open';
  chat: PreparationChat;
}

export interface PreparationStart {
  /**
   * Starts a chat as the agent that prepares the objective for a mission, unless the workspace has
   * an unended one, which is answered whatever else the request says. Rejects with
   * `ObjectiveNotFoundError` for an objective the workspace cannot see. To start a chat, it also
   * rejects with `PreparationNeedsGithubError` for work tracked elsewhere than GitHub, with
   * `MissionScopeUnknownError`, with `PreparationRepositoryRequiredError` or
   * `PreparationRepositoryUnavailableError` for an objective with no repository of its own, as
   * `TaskRouting.route` does, with `AgentGithubAppNotConnectedError`,
   * `AgentGithubAppRefusedError` or `PreparationRepositoryNotCoveredError` for the agent's GitHub
   * App, with `GithubUnreachableError` when reading its grant fails with an HTTP status, with any
   * other failure of that read unchanged, and as `TaskQueue.create` does.
   */
  start(request: PreparationStartRequest): Promise<PreparationStartResult>;
}

export class StoredPreparationStart implements PreparationStart {
  private readonly props: z.output<typeof storedPreparationStartPropsSchema>;

  constructor(props: z.input<typeof storedPreparationStartPropsSchema>) {
    this.props = storedPreparationStartPropsSchema.parse(props);
  }

  async start(
    request: PreparationStartRequest,
  ): Promise<PreparationStartResult> {
    const { workspaceId, objectiveId } = request;
    const objective = await this.props.holdings.find({
      workspaceId,
      id: objectiveId,
    });
    const open = await this.props.chats.findOpen({ workspaceId, objectiveId });
    if (open !== null) {
      return { kind: 'already_open', chat: open };
    }

    try {
      return {
        kind: 'started',
        chat: await this.queueChat({ request, objective }),
      };
    } catch (error) {
      if (!(error instanceof PreparationChatAlreadyOpenError)) {
        throw error;
      }
      const { threadId, taskId } = error;
      return { kind: 'already_open', chat: { threadId, taskId } };
    }
  }

  private async queueChat(props: {
    request: PreparationStartRequest;
    objective: MissionObjective;
  }): Promise<PreparationChat> {
    const { request, objective } = props;
    const { userId, workspaceId, objectiveId, agentId, network } = request;
    if (objective.provider !== 'github') {
      throw new PreparationNeedsGithubError({ objectiveId });
    }
    const scope = ObjectiveMissionScope.of(objective);
    if (scope === null) {
      throw new MissionScopeUnknownError({ objectiveId });
    }

    const repository =
      objectiveRepositories.forPreparation(objective).repository ??
      (await this.chosenRepository(request));
    const { bench } = await this.props.routing.route({
      ...request,
      workOwnerId: userId,
    });
    await this.requireCovered({ workspaceId, agentId, repository });

    const otherRepositories = objectiveRepositories
      .namedBy(objective.epics)
      .filter((other) => other.toLowerCase() !== repository.toLowerCase());
    const { thread, task } = await this.props.queue.create({
      userId,
      workspaceId,
      kind: 'chat',
      question: PreparationPrompt.of({
        scope,
        url: objective.url,
        otherRepositories,
      }),
      title: PreparationPrompt.title(scope),
      repository,
      objectiveId,
      preparationObjectiveId: objectiveId,
      agentId,
      benchId: bench.id,
      network,
    });
    return { threadId: thread.id, taskId: task.id };
  }

  /** The repository the person chose, spelled as the workspace's GitHub connection lists it. */
  private async chosenRepository(
    request: PreparationStartRequest,
  ): Promise<string> {
    const { workspaceId, objectiveId, repository } = request;
    if (repository === undefined) {
      throw new PreparationRepositoryRequiredError({ objectiveId });
    }

    const connections = await this.props.connections.listOwned({
      provider: 'github',
      workspaceId,
    });
    const listed = connections
      .filter((connection) => !connection.suspended)
      .flatMap((connection) => connection.repositories)
      .find(
        (candidate) =>
          !candidate.archived &&
          candidate.fullName.toLowerCase() === repository.toLowerCase(),
      );
    if (listed === undefined) {
      throw new PreparationRepositoryUnavailableError({ repository });
    }
    return listed.fullName;
  }

  private async requireCovered(props: {
    workspaceId: string;
    agentId: string;
    repository: string;
  }): Promise<void> {
    const { workspaceId, agentId: agentProfileId, repository } = props;
    const grant = await this.grantOf({ workspaceId, agentProfileId });
    if (grant.state === 'not_connected') {
      throw new AgentGithubAppNotConnectedError({ agentProfileId });
    }
    if (grant.state === 'broken') {
      throw new AgentGithubAppRefusedError({
        agentProfileId,
        reason: grant.reason,
      });
    }

    const covered = grant.repositories.some(
      (candidate) => candidate.toLowerCase() === repository.toLowerCase(),
    );
    if (!covered) {
      throw new PreparationRepositoryNotCoveredError({ repository });
    }
  }

  private async grantOf(props: {
    workspaceId: string;
    agentProfileId: string;
  }): Promise<AgentGithubGrant> {
    try {
      return await this.props.grants.of(props);
    } catch (error) {
      if (githubFailureSchema.safeParse(error).success) {
        throw new GithubUnreachableError({ cause: error });
      }
      throw error;
    }
  }
}
