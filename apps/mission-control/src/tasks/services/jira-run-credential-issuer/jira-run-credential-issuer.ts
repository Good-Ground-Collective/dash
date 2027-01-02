import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import { CredentialsRevokedError } from '#src/agent-profiles/errors.ts';
import {
  ConnectedJiraRequesterAccounts,
  type JiraRequesterAccounts,
} from '#src/connections/repositories/jira-requester-accounts/jira-requester-accounts.ts';
import type { JiraAgentAccess } from '#src/jira-agent-access/services/jira-agent-access/jira-agent-access.ts';
import {
  type ObjectiveMissionMatch,
  ObjectiveMissionScope,
} from '#src/missions/services/objective-mission-scope/objective-mission-scope.ts';
import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import { DrizzleObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { JiraRunCredential } from '#src/tasks/contracts/jira-run-credentials/jira-run-credential.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { BenchPlace } from '#src/tasks/contracts/task-operations.ts';
import { JiraRunProjects } from '#src/tasks/definitions/jira-run-projects/jira-run-projects.ts';
import { TaskLeaseLostError } from '#src/tasks/errors.ts';
import {
  type MissionObjectives,
  StoredMissionObjectives,
} from '#src/tasks/missions/services/mission-objectives/mission-objectives.ts';
import {
  DrizzleRunJiraAccessRepository,
  type RunJiraAccessRepository,
} from '#src/tasks/repositories/run-jira-access/run-jira-access-repository.ts';

/**
 * How long after a request for a run's credentials arrived the Jira login has to be gathered by. A
 * bench waits 20 seconds for the whole answer, so this leaves time to keep the access and send it.
 */
const gatheredWithinMs = 15_000;

const fencedJiraRunCredentialIssuerPropsSchema = z.object({
  access: z
    .custom<() => JiraAgentAccess | null>()
    .describe('Null while agents’ Jira access is off. Asked for on use.'),
  objectives: z.custom<MissionObjectives>(),
  requesters: z.custom<JiraRequesterAccounts>(),
  runAccess: z.custom<RunJiraAccessRepository>(),
});

/** A bench's claim on a task, whose run asked for its credentials at `requestedAt`. */
export type JiraRunClaim = BenchPlace & {
  task: Task;
  claimId: string;
  requestedAt: Date;
};

/** The Jira objective a run works on, by its id and its scope. */
interface JiraObjectiveRun {
  objectiveId: string;
  scope: ObjectiveMissionMatch;
}

/** A login gathered and the access it came from, not yet kept, or why there is none. */
type GatheredJiraLogin =
  | Extract<JiraRunCredential, { reason: string }>
  | {
      login: Extract<JiraRunCredential, { token: string }>;
      access: Parameters<RunJiraAccessRepository['record']>[0]['access'];
    };

export interface JiraRunCredentialIssuer {
  /**
   * The Jira part of a run's credentials, or `undefined` for a run that is no mission or
   * preparation chat on a Jira objective. A login is answered only once the access it came from is
   * kept on the task. Whatever fails, or is not gathered soon enough after `requestedAt`, is
   * answered as a reason. Keeping the access has no time limit, so that a login is never withheld
   * once its access is kept. Rejects only with `TaskLeaseLostError` or `CredentialsRevokedError`,
   * when the claim stopped being live while a login was gathered.
   */
  issue(claim: JiraRunClaim): Promise<JiraRunCredential | undefined>;
}

export class FencedJiraRunCredentialIssuer implements JiraRunCredentialIssuer {
  private readonly props: z.output<
    typeof fencedJiraRunCredentialIssuerPropsSchema
  >;

  constructor(props: z.input<typeof fencedJiraRunCredentialIssuerPropsSchema>) {
    this.props = fencedJiraRunCredentialIssuerPropsSchema.parse(props);
  }

  async issue(claim: JiraRunClaim): Promise<JiraRunCredential | undefined> {
    const run = FencedJiraRunCredentialIssuer.jiraRunOf(claim.task);
    if (run === null) {
      return undefined;
    }

    try {
      const gathered = await this.gatherInTime(claim, run);
      return 'reason' in gathered ? gathered : await this.keep(claim, gathered);
    } catch (error) {
      if (
        error instanceof TaskLeaseLostError ||
        error instanceof CredentialsRevokedError
      ) {
        throw error;
      }
      if (error instanceof ObjectiveNotFoundError) {
        return { reason: 'objective-not-found' };
      }
      DBOS.logger.warn(
        `No Jira login for task ${claim.task.id}: ${error instanceof Error ? error.name : 'unknown failure'}`,
      );
      return { reason: 'unavailable' };
    }
  }

  /** What `gather` answers, or `unavailable` once the time for it is up. */
  private async gatherInTime(
    claim: JiraRunClaim,
    run: JiraObjectiveRun,
  ): Promise<GatheredJiraLogin> {
    const timeLeftMs =
      claim.requestedAt.getTime() + gatheredWithinMs - Date.now();
    if (timeLeftMs <= 0) {
      return { reason: 'unavailable' };
    }

    let timer: NodeJS.Timeout | undefined;
    const expiry = new Promise<GatheredJiraLogin>((resolve) => {
      timer = setTimeout(() => {
        resolve({ reason: 'unavailable' });
      }, timeLeftMs);
    });
    try {
      return await Promise.race([this.gather(claim.task, run), expiry]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async gather(
    task: Task,
    run: JiraObjectiveRun,
  ): Promise<GatheredJiraLogin> {
    const { workspaceId, ownerUserId, repository } = task;
    const access = this.props.access();
    if (access === null) {
      return { reason: 'access-off' };
    }
    const objective = await this.props.objectives.find({
      workspaceId,
      id: run.objectiveId,
    });
    const { site } = objective;
    if (site === null) {
      return { reason: 'site-not-connected' };
    }

    const answer = await access.login({ workspaceId, site });
    if (answer.login === null) {
      return { reason: answer.reason };
    }
    const requesterAccountId = await this.props.requesters.accountIdOf({
      workspaceId,
      userId: ownerUserId,
      site,
    });

    const { login } = answer;
    return {
      login: {
        token: login.accessToken,
        expiresAt: login.expiresAt.toISOString(),
        cloudId: login.cloudId,
        site,
        ...JiraRunProjects.of({
          level: objective.level,
          key: run.scope.scopeId,
          epics: objective.epics,
        }),
        repository,
        requesterAccountId,
      },
      access: { site, kind: login.source },
    };
  }

  /** The gathered login, once the access it came from is kept on the task. */
  private async keep(
    claim: JiraRunClaim,
    gathered: Extract<GatheredJiraLogin, { login: unknown }>,
  ): Promise<JiraRunCredential> {
    await this.props.runAccess.record({
      workspaceId: claim.task.workspaceId,
      benchId: claim.benchId,
      taskId: claim.task.id,
      claimId: claim.claimId,
      access: gathered.access,
      now: new Date(),
    });
    return gathered.login;
  }

  /** The issuer over the objectives, Jira connections and tasks stored in `database`. */
  static on(props: {
    database: Database;
    jiraAccess: () => JiraAgentAccess | null;
  }): FencedJiraRunCredentialIssuer {
    const { database } = props;
    return new FencedJiraRunCredentialIssuer({
      access: props.jiraAccess,
      objectives: new StoredMissionObjectives({
        reader: new DrizzleObjectiveRecordReader({ database }),
      }),
      requesters: new ConnectedJiraRequesterAccounts({ database }),
      runAccess: new DrizzleRunJiraAccessRepository({ database }),
    });
  }

  /**
   * Read from the task alone, so that a run with no Jira objective is never held up or changed by
   * anything Jira does. Only a Jira objective's link is a `/browse/` address.
   */
  private static jiraRunOf(task: Task): JiraObjectiveRun | null {
    const objectiveId =
      task.mission?.objectiveId ?? task.preparationObjectiveId;
    const { epic, initiative } = task.links;
    const url = epic ?? initiative;
    if (objectiveId === null || url === undefined) {
      return null;
    }
    const scope = ObjectiveMissionScope.of({
      provider: 'jira',
      level: epic === undefined ? 'initiative' : 'epic',
      url,
    });
    return scope === null ? null : { objectiveId, scope };
  }
}
