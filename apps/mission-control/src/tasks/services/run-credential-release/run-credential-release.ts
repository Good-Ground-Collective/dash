import { z } from 'zod';

import type { AgentRunCredentialIssuer } from '#src/agent-profiles/services/agent-run-credential-issuer/agent-run-credential-issuer.ts';
import type { RunClaudeTokens } from '#src/agent-profiles/services/run-claude-tokens/run-claude-tokens.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { flightRulesPluginId } from '#src/benches/definitions/flight-rules-plugin/flight-rules-plugin.ts';
import type { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';
import type { BenchTaskRunCredentials } from '#src/tasks/contracts/bench-task-routes.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { BenchPlace } from '#src/tasks/contracts/task-operations.ts';
import { RunClaims } from '#src/tasks/definitions/run-claims/run-claims.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import type { JiraRunCredentialIssuer } from '#src/tasks/services/jira-run-credential-issuer/jira-run-credential-issuer.ts';
import {
  LinkedPersonalRunCredentialIssuer,
  type PersonalRunCredentialIssuer,
} from '#src/tasks/services/personal-run-credential-issuer/personal-run-credential-issuer.ts';

const fencedRunCredentialReleasePropsSchema = z.object({
  tasks: z.custom<Pick<TaskRepository, 'held'>>(),
  issuer: z.custom<AgentRunCredentialIssuer>(),
  personalIssuer: z.custom<PersonalRunCredentialIssuer>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  jiraIssuer: z.custom<JiraRunCredentialIssuer>(),
});

/** What the credentials of a run are gathered from. */
export interface RunCredentialSources {
  runCredentialIssuer: AgentRunCredentialIssuer;
  runClaudeTokens: RunClaudeTokens;
  /** GitHub's connections, or undefined while GitHub is not configured. */
  ownedGithub: () =>
    Pick<OwnedConnections, 'userGrant' | 'linkedAccount'> | undefined;
}

export interface RunCredentialRelease {
  /**
   * The credentials of the task's run, for the bench that holds it under `claimId` with an
   * unexpired lease. Rejects with `TaskLeaseLostError` for any other caller, and with
   * `CredentialsRevokedError` for a task whose credentials were revoked. A task with no agent
   * gets its starter's credentials, with the refusals of `PersonalRunCredentialIssuer.issue`; the
   * agent-side refusals, including a missing profile and agent identities being turned off, are
   * those of `AgentRunCredentialIssuer.issue`. The run is restricted unless its starter paired the
   * bench. An agent's preparation chat lists flight-rules among its plugins, whether or not the
   * agent's profile does. A mission or preparation chat on a Jira objective also gets `jira`, as
   * `JiraRunCredentialIssuer.issue` answers it: a Jira that fails or is slow does not withhold the
   * other credentials, and the time for it counts from the start of this call.
   */
  issue(
    props: BenchPlace & { taskId: string; claimId: string },
  ): Promise<BenchTaskRunCredentials>;
}

/** Releases a run's secrets only to the bench whose claim on the task is still live. */
export class FencedRunCredentialRelease implements RunCredentialRelease {
  private readonly tasks: Pick<TaskRepository, 'held'>;
  private readonly issuer: AgentRunCredentialIssuer;
  private readonly personalIssuer: PersonalRunCredentialIssuer;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly jiraIssuer: JiraRunCredentialIssuer;

  constructor(props: z.input<typeof fencedRunCredentialReleasePropsSchema>) {
    const parsed = fencedRunCredentialReleasePropsSchema.parse(props);
    this.tasks = parsed.tasks;
    this.issuer = parsed.issuer;
    this.personalIssuer = parsed.personalIssuer;
    this.principals = parsed.principals;
    this.jiraIssuer = parsed.jiraIssuer;
  }

  async issue(
    props: BenchPlace & { taskId: string; claimId: string },
  ): Promise<BenchTaskRunCredentials> {
    const requestedAt = new Date();
    const held = await this.tasks.held(props);
    const task = RunClaims.live({
      task: held.find(({ id }) => id === props.taskId),
      taskId: props.taskId,
      claimId: props.claimId,
      now: new Date(),
    });

    const credentials = await this.gather(task, props.benchId);
    const jira = await this.jiraIssuer.issue({
      task,
      workspaceId: task.workspaceId,
      benchId: props.benchId,
      claimId: props.claimId,
      requestedAt,
    });
    return jira === undefined ? credentials : { ...credentials, jira };
  }

  /** The credentials every run has, whatever tracker its work is in. */
  private async gather(
    task: Task & { claimedAt: Date },
    benchId: string,
  ): Promise<BenchTaskRunCredentials> {
    const bench = await this.principals.find({ id: benchId });
    const restricted = bench?.ownerUserId !== task.ownerUserId;
    const run = {
      workspaceId: task.workspaceId,
      starterUserId: task.ownerUserId,
      claudeTokenId: task.claudeTokenId,
      claimedAt: task.claimedAt,
    };
    if (task.agentId === null) {
      const personal = await this.personalIssuer.issue(run);
      return { work: 'personal', restricted, ...personal };
    }

    const agent = await this.issuer.issue({
      ...run,
      agentProfileId: task.agentId,
    });
    return {
      work: 'agent',
      restricted,
      ...agent,
      plugins: FencedRunCredentialRelease.plugins(task, agent.plugins),
    };
  }

  /** The release over `tasks`, with `principals` naming who paired each bench. */
  static on(
    props: RunCredentialSources & {
      tasks: Pick<TaskRepository, 'held'>;
      principals: Pick<ServicePrincipalRepository, 'find'>;
      jiraIssuer: JiraRunCredentialIssuer;
    },
  ): FencedRunCredentialRelease {
    return new FencedRunCredentialRelease({
      tasks: props.tasks,
      issuer: props.runCredentialIssuer,
      personalIssuer: new LinkedPersonalRunCredentialIssuer({
        claudeTokens: props.runClaudeTokens,
        ownedGithub: props.ownedGithub,
      }),
      principals: props.principals,
      jiraIssuer: props.jiraIssuer,
    });
  }

  /** A container loads only the plugins listed, and planning an objective needs flight-rules. */
  private static plugins(task: Task, profilePlugins: string[]): string[] {
    return task.preparationObjectiveId === null
      ? profilePlugins
      : [...new Set([...profilePlugins, flightRulesPluginId])];
  }
}
