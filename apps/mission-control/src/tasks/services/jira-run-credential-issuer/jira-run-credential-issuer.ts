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
 * How long the Jira part of an answer may take. A bench waits 20 seconds for the whole answer,
 * which the other credentials are gathered within too.
 */
const deadlineMs = 8_000;

const fencedJiraRunCredentialIssuerPropsSchema = z.object({
  access: z
    .custom<() => JiraAgentAccess | null>()
    .describe('Null while agents’ Jira access is off. Asked for on use.'),
  objectives: z.custom<MissionObjectives>(),
  requesters: z.custom<JiraRequesterAccounts>(),
  runAccess: z.custom<RunJiraAccessRepository>(),
});

/** A bench's claim on a task, whose run asks for its credentials. */
export type JiraRunClaim = BenchPlace & { task: Task; claimId: string };

/** The Jira objective a run works on, by its id and its scope. */
interface JiraObjectiveRun {
  objectiveId: string;
  scope: ObjectiveMissionMatch;
}

export interface JiraRunCredentialIssuer {
  /**
   * The Jira part of a run's credentials, or `undefined` for a run that is no mission or
   * preparation chat on a Jira objective. A login is answered only once the access it came from is
   * kept on the task. Whatever fails or takes too long is answered as a reason. Rejects only with
   * `TaskLeaseLostError` or `CredentialsRevokedError`, when the claim stopped being live while a
   * login was gathered.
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

    const deadline = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const expiry = new Promise<JiraRunCredential>((resolve) => {
      timer = setTimeout(() => {
        deadline.abort();
        resolve({ reason: 'unavailable' });
      }, deadlineMs);
    });
    try {
      return await Promise.race([
        this.answer({ claim, run, signal: deadline.signal }),
        expiry,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async answer(props: {
    claim: JiraRunClaim;
    run: JiraObjectiveRun;
    signal: AbortSignal;
  }): Promise<JiraRunCredential> {
    try {
      return await this.gather(props);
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
        `No Jira login for task ${props.claim.task.id}: ${error instanceof Error ? error.name : 'unknown failure'}`,
      );
      return { reason: 'unavailable' };
    }
  }

  private async gather(props: {
    claim: JiraRunClaim;
    run: JiraObjectiveRun;
    signal: AbortSignal;
  }): Promise<JiraRunCredential> {
    const { claim, run, signal } = props;
    const { workspaceId, ownerUserId, repository, id: taskId } = claim.task;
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

    signal.throwIfAborted();
    const { login } = answer;
    await this.props.runAccess.record({
      workspaceId,
      benchId: claim.benchId,
      taskId,
      claimId: claim.claimId,
      access: { site, kind: login.source },
      now: new Date(),
    });
    return {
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
    };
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
