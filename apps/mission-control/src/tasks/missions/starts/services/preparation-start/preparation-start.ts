import { z } from 'zod';

import {
  type ObjectiveMissionMatch,
  ObjectiveMissionScope,
} from '#src/missions/services/objective-mission-scope/objective-mission-scope.ts';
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
  RepositoryRequiredError,
} from '#src/tasks/missions/errors.ts';
import type { JiraStarterNotes } from '#src/tasks/missions/services/jira-starter-notes/jira-starter-notes.ts';
import type { MissionObjectives } from '#src/tasks/missions/services/mission-objectives/mission-objectives.ts';
import { objectiveRepositories } from '#src/tasks/missions/services/objective-repositories/objective-repositories.ts';
import { PreparationPrompt } from '#src/tasks/missions/services/preparation-prompt/preparation-prompt.ts';
import type { WorkRepositories } from '#src/tasks/missions/services/work-repositories/work-repositories.ts';
import type { PreparationChatRepository } from '#src/tasks/repositories/preparation-chats/preparation-chat-repository.ts';
import type { TaskQueue } from '#src/tasks/services/task-queue/task-queue.ts';
import type { TaskRouting } from '#src/tasks/services/task-routing/task-routing.ts';

const storedPreparationStartPropsSchema = z.object({
  holdings: z.custom<MissionObjectives>(),
  chats: z.custom<PreparationChatRepository>(),
  repositories:
    z.custom<Pick<WorkRepositories, 'usableOrNull' | 'requireCovered'>>(),
  routing: z.custom<TaskRouting>(),
  queue: z.custom<Pick<TaskQueue, 'create'>>(),
  starterNotes: z.custom<JiraStarterNotes>(),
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
   * `MissionScopeUnknownError`, with `RepositoryRequiredError` or `RepositoryUnavailableError`
   * for an objective with no repository of its own, as `TaskRouting.route` does, as
   * `WorkRepositories.requireCovered` does for the agent's GitHub App, and as `TaskQueue.create`
   * does.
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

    const repository = await this.props.repositories.usableOrNull({
      asker: 'preparation',
      workspaceId,
      objective,
      picked: request.repository,
    });
    if (repository === null) {
      throw new RepositoryRequiredError({
        asker: 'preparation',
        objectiveId,
      });
    }
    const { bench } = await this.props.routing.route({
      ...request,
      workOwnerId: userId,
    });
    await this.props.repositories.requireCovered({
      asker: 'preparation',
      workspaceId,
      agentId,
      repository,
    });

    const question = await this.questionOf({
      request,
      objective,
      scope,
      repository,
    });
    const { thread, task } = await this.props.queue.create({
      userId,
      workspaceId,
      kind: 'chat',
      question,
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

  /** The chat's first message, about the objective's other repositories and who asked for it. */
  private async questionOf(props: {
    request: PreparationStartRequest;
    objective: MissionObjective;
    scope: ObjectiveMissionMatch;
    repository: string;
  }): Promise<string> {
    const { request, objective, scope, repository } = props;
    const otherRepositories = objectiveRepositories
      .namedBy(objective.epics)
      .filter((other) => other.toLowerCase() !== repository.toLowerCase());
    const notes = await this.props.starterNotes.linesFor({
      workspaceId: request.workspaceId,
      userId: request.userId,
      objective,
    });
    return PreparationPrompt.of({
      scope,
      url: objective.url,
      otherRepositories,
      notes,
    });
  }
}
