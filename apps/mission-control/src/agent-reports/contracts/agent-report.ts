import type { AgentReport } from '@good-ground-collective/agentic-communication-standards';

/** An `agent.report` as the mailbox hands it over. */
export type AgentReportMessage = AgentReport;

/**
 * A report ready to be stored. `claimedTaskId` is the task the sender says it runs, which is
 * linked only when the task turns out to be the sender's. A value the sender and Mission Control
 * don't know is `null`.
 */
export interface AgentReportDraft {
  id: string;
  workspaceId: string;
  reportedBy: string;
  claimedTaskId: string | null;
  reporterName: string;
  harness: string;
  sessionId: string;
  agentId: string | null;
  agentType: string | null;
  repository: string | null;
  kind: AgentReportMessage['payload']['kind'];
  area: string;
  component: string | null;
  summary: string;
  details: string;
  workaround: string | null;
  suggestion: string | null;
  dashHooksVersion: string | null;
  benchName: string | null;
  daemonVersion: string | null;
  sandbox: string | null;
  writtenAt: Date;
}

/** What storing a report answers: `created`, `duplicate` for one the workspace already has, `id-in-use` for an id another workspace stored, or `report-limit` when the session filed as many as it may. */
export interface AgentReportStoreResult {
  kind: 'created' | 'duplicate' | 'id-in-use' | 'report-limit';
}
