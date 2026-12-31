import type { AgentReportDraft } from '#src/agent-reports/contracts/agent-report.ts';

/** A report as stored: the draft, with the task it was linked to in place of the one it claimed. */
export type StoredAgentReport = Omit<AgentReportDraft, 'claimedTaskId'> & {
  taskId: string | null;
};
