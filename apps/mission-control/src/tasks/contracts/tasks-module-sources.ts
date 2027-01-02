import type { AgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import type { ClaudeTokenRunReports } from '#src/agent-profiles/services/claude-token-run-reports/claude-token-run-reports.ts';
import type { ClaudeTokenSelection } from '#src/agent-profiles/services/claude-token-selection/claude-token-selection.ts';
import type { SessionQuestions } from '#src/agents/services/session-questions/session-questions.ts';
import type { ObjectStore } from '#src/artifacts/services/object-store/object-store.ts';
import type { AuthModule } from '#src/auth/module.ts';
import type { JiraAgentAccess } from '#src/jira-agent-access/services/jira-agent-access/jira-agent-access.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { RunCredentialSources } from '#src/tasks/services/run-credential-release/run-credential-release.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type { MembershipChanges } from '#src/workspaces/services/membership-changes/membership-changes.ts';

/** What the composition root hands the module to wire itself from. */
export interface TasksModuleSources extends RunCredentialSources {
  database: Database;
  auth: Pick<AuthModule, 'identity' | 'agentAuthentication'>;
  workspaces: Pick<WorkspaceRepository, 'membership'>;
  liveEvents: LiveEvents;
  membershipChanges: Pick<MembershipChanges, 'onDeparture'>;
  sessionQuestions: SessionQuestions;
  store: ObjectStore | null;
  agents: AgentProfileLookup;
  tokenSelection: ClaudeTokenSelection;
  tokenRunReports: ClaudeTokenRunReports;
  /** The agents' Jira access, or null while it is off. Asked for on use, because it is wired after this module. */
  jiraAccess: () => JiraAgentAccess | null;
}
