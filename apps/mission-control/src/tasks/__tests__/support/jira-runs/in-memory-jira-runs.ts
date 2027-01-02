import { z } from 'zod';

import type { JiraAgentLoginAnswer } from '#src/jira-agent-access/contracts/jira-agent-login.ts';
import type { JiraAgentAccess } from '#src/jira-agent-access/services/jira-agent-access/jira-agent-access.ts';
import { InMemoryJiraPeople } from '#src/tasks/__tests__/support/jira-runs/in-memory-jira-people.ts';
import type { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { InMemoryMissionObjectives } from '#src/tasks/__tests__/support/missions/in-memory-mission-objectives.ts';
import { HeldTaskObjectives } from '#src/tasks/__tests__/support/missions/held-task-objectives.ts';
import {
  FencedJiraRunCredentialIssuer,
  type JiraRunCredentialIssuer,
} from '#src/tasks/services/jira-run-credential-issuer/jira-run-credential-issuer.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** A token no stored row, log line or error may hold. */
export const jiraRunToken = 'jira-access-token-that-must-stay-secret';

const inMemoryJiraRunsPropsSchema = z.object({
  world: z.custom<InMemoryTaskWorld>(),
});

/**
 * The Jira part of a run's credentials over the task tests' objectives, with agents' access that
 * gives the app's login until a test changes `answer`.
 */
export class InMemoryJiraRuns {
  readonly issuer: JiraRunCredentialIssuer;
  readonly objectives = new InMemoryMissionObjectives({
    visibleTo: () => foundingWorkspaceId,
  });
  readonly people = new InMemoryJiraPeople();
  /** The sites a login was asked for, with the workspace. */
  readonly asked: { workspaceId: string; site: string }[] = [];
  /** False as on a server with no Jira token secret. */
  on = true;

  constructor(props: z.input<typeof inMemoryJiraRunsPropsSchema>) {
    const { world } = inMemoryJiraRunsPropsSchema.parse(props);
    HeldTaskObjectives.into(this.objectives);
    const access: JiraAgentAccess = {
      login: async (asked) => {
        this.asked.push(asked);
        return this.answer();
      },
    };
    this.issuer = new FencedJiraRunCredentialIssuer({
      access: () => (this.on ? access : null),
      objectives: this.objectives,
      requesters: this.people,
      runAccess: world.runJiraAccess,
    });
  }

  /** What the next login is. A test may replace it with one that fails or hangs. */
  answer: () => Promise<JiraAgentLoginAnswer> = async () =>
    InMemoryJiraRuns.login('app');

  static login(source: 'app' | 'service-account'): JiraAgentLoginAnswer {
    return {
      login: {
        source,
        site: 'acme.atlassian.net',
        cloudId: 'cloud-1',
        baseUrl: 'https://api.atlassian.com/ex/jira/cloud-1',
        accessToken: jiraRunToken,
        expiresAt: new Date('2030-01-01T01:00:00Z'),
      },
    };
  }
}
