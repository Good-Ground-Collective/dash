import type { AgentProfile } from '#lib/api/agent-profiles/agent-profile-contracts.ts';
import type { ClaudeToken } from '#lib/api/claude-tokens/claude-token-contracts.ts';
import type { GithubConnectStatus } from '#lib/api/github-connect/github-connect-contracts.ts';
import type {
  ObjectiveMissionRead,
  ObjectiveMissionReport,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';
import type {
  EpicObjective,
  InitiativeObjective,
} from '#lib/api/objectives-contracts.ts';
import { MissionChatState } from '#lib/objectives/mission/chat/mission-chat-state.ts';
import { ObjectiveMission } from '#lib/objectives/mission/objective-mission.ts';
import {
  type ListedRepository,
  RepositoryChoices,
} from '#lib/repository-picker/repository-choices.ts';
import type { TaskBenchChoices } from '#lib/tasks/task-bench-choices.ts';

/** The base branch where no default branch is known. */
export const fallbackBranch = 'main';

/** What the Start mission sheet is filled from. A part that could not be read is `null`. */
export interface MissionStartOffer {
  objectiveId: string;
  /** The tracker connection the objective is read through. */
  connectionId: string;
  kind: 'initiative' | 'epic';
  title: string;
  /** The initiative an epic belongs to, `null` for an initiative or an epic standing alone. */
  initiativeTitle: string | null;
  trackerUrl: string;
  provider: string;
  /** The owner's agents that aren't archived. */
  agents: AgentProfile[] | null;
  tokens: ClaudeToken[] | null;
  benches: TaskBenchChoices | null;
  /** The signed-in person's GitHub login, `null` when they linked none or it couldn't be read. */
  login: string | null;
  baseBranch: string;
  /** What a repository picker offers, `null` when it couldn't be read. */
  repositories: ListedRepository[] | null;
}

/** The reads a sheet is filled from, each `null` when it failed. */
export interface MissionStartReads {
  agents: AgentProfile[] | null;
  tokens: ClaudeToken[] | null;
  connect: GithubConnectStatus | null;
}

/** An initiative an epic is placed in, with its mission read, `null` when that read failed. */
export interface MissionStartParent {
  title: string;
  mission: ObjectiveMissionRead | null;
}

/** Whether an objective page may start a mission, and what its sheet starts with. */
export class MissionStartOffers {
  /** The initiatives an epic is placed in: none for an initiative or an epic standing alone. */
  static parentsOf(props: {
    objective: InitiativeObjective | EpicObjective;
    initiatives: readonly InitiativeObjective[];
  }): InitiativeObjective[] {
    return props.initiatives.filter(({ epics }) =>
      epics.some(({ id }) => id === props.objective.id),
    );
  }

  /**
   * `null` when a mission read failed, a mission the person started there is unended, the
   * objective is done, its own snapshot shows a live run, or an initiative the epic is in covers
   * it at `now`.
   */
  static of(props: {
    objective: InitiativeObjective | EpicObjective;
    parents: readonly MissionStartParent[];
    mission: ObjectiveMissionRead | null;
    benches: TaskBenchChoices | null;
    reads: MissionStartReads;
    now: Date;
  }): MissionStartOffer | null {
    const { objective, parents, mission, reads, now } = props;
    const kind =
      'epics' in objective && !objective.standalone ? 'initiative' : 'epic';
    if (mission === null || objective.status === 'done') return null;
    if (MissionStartOffers.hasOpenChat(mission)) return null;
    const own = mission.mission;
    if (
      own?.status.scope.kind === kind &&
      MissionStartOffers.showsLiveRun(own, now)
    ) {
      return null;
    }
    if (parents.some((parent) => MissionStartOffers.covers(parent, now))) {
      return null;
    }

    return {
      objectiveId: objective.id,
      connectionId: objective.connectionId,
      kind,
      title: objective.title,
      initiativeTitle: parents[0]?.title ?? null,
      trackerUrl: objective.url,
      provider: objective.provider,
      agents:
        reads.agents?.filter(({ archivedAt }) => archivedAt === null) ?? null,
      tokens: reads.tokens,
      benches: props.benches,
      login: reads.connect?.account?.login ?? null,
      baseBranch:
        kind === 'epic'
          ? MissionStartOffers.branchOf(objective.url, reads.connect)
          : fallbackBranch,
      repositories:
        reads.connect === null
          ? null
          : RepositoryChoices.listed(reads.connect.connections),
    };
  }

  private static hasOpenChat({ missionChat }: ObjectiveMissionRead): boolean {
    return (
      missionChat !== null && new MissionChatState({ chat: missionChat }).open
    );
  }

  /**
   * An initiative covers its epics while the mission chat on it is unended, and, whatever that
   * chat's state, while its latest snapshot shows a live run. An unread initiative may cover
   * them, so it counts.
   */
  private static covers({ mission }: MissionStartParent, now: Date): boolean {
    if (mission === null || MissionStartOffers.hasOpenChat(mission)) {
      return true;
    }
    const report = mission.mission;
    return report !== null && MissionStartOffers.showsLiveRun(report, now);
  }

  /**
   * A live run has the go-ahead, is unfinished, has reported within the silence limit and has not
   * been handed a stop.
   */
  private static showsLiveRun(
    report: ObjectiveMissionReport,
    now: Date,
  ): boolean {
    if ((report.status.run ?? null) === null) return false;
    const run = new ObjectiveMission({ report });
    const health = run.health.stateAt(now).status;
    return (
      (health === 'running' || health === 'waiting') &&
      run.stopRequest.stateAt(now) !== 'delivered'
    );
  }

  /** The default branch of the repository the epic's issue URL names, else `main`. */
  private static branchOf(
    url: string,
    connect: GithubConnectStatus | null,
  ): string {
    const [, owner, name] = new URL(url).pathname.split('/');
    const fullName = `${owner ?? ''}/${name ?? ''}`.toLowerCase();
    const repository = connect?.connections
      .flatMap(({ repositories }) => repositories)
      .find((candidate) => candidate.fullName.toLowerCase() === fullName);
    return repository?.defaultBranch ?? fallbackBranch;
  }
}
