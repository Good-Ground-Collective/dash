import type { BenchTasksHarness } from '#src/tasks/__tests__/support/bench/bench-tasks-harness.ts';
import { taskObjectives } from '#src/tasks/__tests__/support/in-memory-objective-links.ts';
import type { CredentialRuns } from '#src/tasks/__tests__/support/run-credential-release/credential-runs.ts';
import type { NewTask } from '#src/tasks/contracts/task.ts';

export const jiraEpicUrl = 'https://acme.atlassian.net/browse/APP-7';
export const jiraIdeaUrl = 'https://acme.atlassian.net/browse/IDEA-3';

/** The changes that make a queued task a mission on an objective. */
export class JiraRunTasks {
  static mission(
    props: {
      objectiveId?: string;
      scopeKind?: 'epic' | 'initiative';
      url?: string;
    } = {},
  ): Partial<NewTask> {
    const {
      objectiveId = taskObjectives.jiraEpic,
      scopeKind = 'epic',
      url = jiraEpicUrl,
    } = props;
    return {
      kind: 'chat',
      repository: 'acme/app',
      links: scopeKind === 'epic' ? { epic: url } : { initiative: url },
      mission: {
        objectiveId,
        scopeKind,
        scopeId: url.slice(url.lastIndexOf('/') + 1),
        settings: {
          trustedLogins: ['octocat'],
          baseBranch: 'main',
          ticketsInFlight: 1,
          sandbox: 'container',
        },
      },
    };
  }

  /** A run of a mission on the Jira epic, claimed by the bench and asking for its credentials. */
  static async claimedMission(props: {
    harness: BenchTasksHarness;
    runs: CredentialRuns;
    changes?: Partial<NewTask>;
  }) {
    const run = await props.runs.claimed({
      changes: props.changes ?? JiraRunTasks.mission(),
    });
    return {
      ...run,
      fetch: () => props.runs.fetch(run),
      stored: () => props.harness.stored(run.taskId),
    };
  }
}
