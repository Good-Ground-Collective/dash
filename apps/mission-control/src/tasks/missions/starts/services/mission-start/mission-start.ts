import type { SandboxMark } from '@dash/integrations-core';
import { z } from 'zod';

import type { ClaudeTokenSelection } from '#src/agent-profiles/services/claude-token-selection/claude-token-selection.ts';
import { macOperatingSystem } from '#src/benches/definitions/bench-operating-system/bench-operating-system.ts';
import { ObjectiveMissionScope } from '#src/missions/services/objective-mission-scope/objective-mission-scope.ts';
import type { TaskMission } from '#src/tasks/contracts/task-mission.ts';
import type { TaskRequester } from '#src/tasks/contracts/task-requester.ts';
import type { MissionObjective } from '#src/tasks/missions/contracts/mission-objective.ts';
import type {
  MissionStartBody,
  StartedMission,
} from '#src/tasks/missions/contracts/mission-start-routes.ts';
import { MissionSandbox } from '#src/tasks/missions/definitions/mission-sandbox/mission-sandbox.ts';
import {
  MissionAlreadyRunningError,
  MissionBenchCannotChatError,
  MissionClaudeTokenNotLentError,
  MissionHostNeedsMacError,
  MissionHostNotConfirmedError,
  MissionScopeUnknownError,
  MissionTooLargeError,
} from '#src/tasks/missions/errors.ts';
import type {
  MissionTaskRepository,
  NewMission,
} from '#src/tasks/missions/repositories/mission-tasks/mission-task-repository.ts';
import type {
  MissionCheckout,
  MissionCheckouts,
} from '#src/tasks/missions/starts/services/mission-checkouts/mission-checkouts.ts';
import type { MissionObjectives } from '#src/tasks/missions/services/mission-objectives/mission-objectives.ts';
import type { JiraStarterNotes } from '#src/tasks/missions/services/jira-starter-notes/jira-starter-notes.ts';
import { MissionPrompt } from '#src/tasks/missions/services/mission-prompt/mission-prompt.ts';
import type { WorkRepositories } from '#src/tasks/missions/services/work-repositories/work-repositories.ts';
import type { BenchCapabilities } from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import type {
  ObjectiveLinks,
  ObjectiveScope,
} from '#src/tasks/services/objective-links/objective-links.ts';
import type { TaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import type { TaskRoute } from '#src/tasks/services/task-routing/task-route.ts';
import type { TaskRouting } from '#src/tasks/services/task-routing/task-routing.ts';
import type { BenchSlots } from '#src/tasks/slots/services/bench-slots/bench-slots.ts';

const storedMissionStartPropsSchema = z.object({
  objectives: z.custom<ObjectiveLinks>(),
  holdings: z.custom<MissionObjectives>(),
  checkouts: z.custom<MissionCheckouts>(),
  repositories: z.custom<Pick<WorkRepositories, 'requireCovered'>>(),
  routing: z.custom<TaskRouting>(),
  capabilities: z.custom<BenchCapabilities>(),
  tokenLoans: z.custom<Pick<ClaudeTokenSelection, 'isLent'>>(),
  slots: z.custom<BenchSlots>(),
  missions: z.custom<MissionTaskRepository>(),
  announcements: z.custom<TaskAnnouncements>(),
  starterNotes: z.custom<JiraStarterNotes>(),
});

/** What the person asked to run, and on what. */
export type MissionStartRequest = MissionStartBody &
  TaskRequester & {
    objectiveId: string;
  };

export interface MissionStart {
  /**
   * Starts a mission on the objective: a chat as the agent, on one of its benches, whose first
   * message tells it to run the objective. Rejects with `ObjectiveNotFoundError`,
   * `AgentProfileNotFoundError`, `TaskBenchNotAssignedError`, `MissionBenchCannotChatError`,
   * `MissionClaudeTokenNotLentError`, `MissionTooLargeError`, `MissionScopeUnknownError`, as
   * `TaskRouting.route` does for the bench, which refuses a Personal bench the person did not
   * pair with `TaskBenchPersonalError`, and with `MissionAlreadyRunningError` while the
   * workspace has an unended mission on the objective, whoever started it. It also rejects as
   * `MissionCheckouts.of` does for the repository and base branch, and, when there is a
   * repository, as `WorkRepositories.requireCovered` does for the agent's GitHub App.
   *
   * Where the mission runs is decided here from the stored marks, as `MissionSandbox` reads them. A
   * mission for the host is refused with `MissionHostNeedsMacError` for a bench that is not a
   * Mac, and then with `MissionHostNotConfirmedError` unless the person confirmed it. A mission
   * for the host is not cut off from anything, so it is stored as `internet` whatever was asked.
   */
  start(request: MissionStartRequest): Promise<StartedMission>;
}

export class StoredMissionStart implements MissionStart {
  private readonly props: z.output<typeof storedMissionStartPropsSchema>;

  constructor(props: z.input<typeof storedMissionStartPropsSchema>) {
    this.props = storedMissionStartPropsSchema.parse(props);
  }

  async start(request: MissionStartRequest): Promise<StartedMission> {
    const objective = await this.props.objectives.resolve(request);
    const held = await this.props.holdings.find({
      workspaceId: request.workspaceId,
      id: request.objectiveId,
    });
    const { sandbox } = MissionSandbox.resolve(held);
    const scope = StoredMissionStart.scopeOf({ request, objective });
    const checkout = await this.checkoutOf({ request, held });
    const mission = StoredMissionStart.missionOn({
      request,
      scope,
      sandbox,
      checkout,
    });

    const route = await this.props.routing.route({
      ...request,
      workOwnerId: request.userId,
    });
    await this.requireRunnable({ request, sandbox, benchId: route.bench.id });
    await this.requireCovered({ request, checkout });

    const notes = await this.props.starterNotes.linesFor({
      workspaceId: request.workspaceId,
      userId: request.userId,
      objective: held,
    });
    const now = new Date();
    const started = await this.props.missions.start(
      StoredMissionStart.newMission({
        request,
        objective,
        mission,
        repository: checkout.repository,
        route,
        notes,
        now,
      }),
    );
    if (started.kind === 'already_running') {
      throw new MissionAlreadyRunningError(started);
    }
    await this.props.announcements.announce({ task: started.task, now });
    return { threadId: started.thread.id, taskId: started.task.id };
  }

  private checkoutOf(props: {
    request: MissionStartRequest;
    held: MissionObjective;
  }): Promise<MissionCheckout> {
    const { request, held } = props;
    return this.props.checkouts.of({
      workspaceId: request.workspaceId,
      objectiveId: request.objectiveId,
      objective: held,
      picked: request.repository,
      baseBranch: request.baseBranch,
    });
  }

  private async requireCovered(props: {
    request: MissionStartRequest;
    checkout: MissionCheckout;
  }): Promise<void> {
    const { workspaceId, agentId } = props.request;
    const { repository } = props.checkout;
    if (repository !== null) {
      await this.props.repositories.requireCovered({
        asker: 'mission',
        workspaceId,
        agentId,
        repository,
      });
    }
  }

  private async requireRunnable(props: {
    request: MissionStartRequest;
    sandbox: SandboxMark;
    benchId: string;
  }): Promise<void> {
    const { benchId, request, sandbox } = props;
    const { chat, os } = await this.props.capabilities.of({ benchId });
    if (!chat) {
      throw new MissionBenchCannotChatError({ benchId });
    }
    if (sandbox === 'host' && os !== macOperatingSystem) {
      throw new MissionHostNeedsMacError({ benchId });
    }
    if (sandbox === 'host' && request.hostConfirmed !== true) {
      throw new MissionHostNotConfirmedError();
    }

    const { claudeTokenId, agentId } = request;
    if (
      claudeTokenId !== undefined &&
      !(await this.props.tokenLoans.isLent({
        workspaceId: request.workspaceId,
        agentProfileId: agentId,
        starterUserId: request.userId,
        claudeTokenId,
      }))
    ) {
      throw new MissionClaudeTokenNotLentError({ claudeTokenId });
    }

    const weight = StoredMissionStart.weightOf(request);
    const { capacity } = await this.props.slots.of({
      workspaceId: request.workspaceId,
      benchId,
    });
    if (weight > capacity) {
      throw new MissionTooLargeError({ weight, capacity });
    }
  }

  /** The mission itself, and one slot for each ticket it works on at once. */
  private static weightOf(request: MissionStartRequest): number {
    return 1 + request.ticketsInFlight;
  }

  private static scopeOf(props: {
    request: MissionStartRequest;
    objective: ObjectiveScope;
  }): Pick<TaskMission, 'scopeKind' | 'scopeId'> {
    const { request, objective } = props;
    const url = objective.links.epic ?? objective.links.initiative ?? '';
    const scope = ObjectiveMissionScope.of({
      provider: objective.provider,
      level: objective.scopeKind,
      url,
    });
    if (scope === null) {
      throw new MissionScopeUnknownError({
        objectiveId: request.objectiveId,
      });
    }
    return { scopeKind: scope.scopeKind, scopeId: scope.scopeId };
  }

  private static missionOn(props: {
    request: MissionStartRequest;
    scope: Pick<TaskMission, 'scopeKind' | 'scopeId'>;
    sandbox: SandboxMark;
    checkout: MissionCheckout;
  }): TaskMission {
    const { request, scope, sandbox, checkout } = props;
    const { objectiveId, trustedLogins, ticketsInFlight } = request;
    const { baseBranch } = checkout;
    return {
      objectiveId,
      ...scope,
      settings: { trustedLogins, baseBranch, ticketsInFlight, sandbox },
    };
  }

  private static newMission(props: {
    request: MissionStartRequest;
    objective: ObjectiveScope;
    mission: TaskMission;
    repository: string | null;
    route: TaskRoute;
    notes: readonly string[];
    now: Date;
  }): NewMission {
    const { request, objective, mission, repository, route, now } = props;
    const { userId, workspaceId, claudeTokenId } = request;
    return {
      thread: {
        workspaceId,
        ownerUserId: userId,
        title: MissionPrompt.title(mission),
        scopeKind: objective.scopeKind,
        scopeId: objective.scopeId,
        ticketRef: null,
        repository,
      },
      task: {
        workspaceId,
        parentTaskId: null,
        origin: 'new',
        ownerUserId: userId,
        benchId: route.bench.id,
        benchName: route.bench.name,
        agentId: route.agentId,
        kind: 'chat',
        question: MissionPrompt.of(mission, props.notes),
        repository,
        links: objective.links,
        queuedAt: now,
        slotWeight: StoredMissionStart.weightOf(request),
        mission,
        claudeTokenPinId: claudeTokenId,
        network:
          mission.settings.sandbox === 'host' ? 'internet' : request.network,
      },
      now,
    };
  }
}
