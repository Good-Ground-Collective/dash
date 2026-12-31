import { agentReportsPerSessionMax } from '@good-ground-collective/agentic-communication-standards';

import type { BenchTask } from '#src/agent-reports/__tests__/support/bench-task.ts';
import type { StoredAgentReport } from '#src/agent-reports/__tests__/support/stored-agent-report.ts';
import type {
  AgentReportDraft,
  AgentReportStoreResult,
} from '#src/agent-reports/contracts/agent-report.ts';
import type { AgentReportRepository } from '#src/agent-reports/repositories/agent-reports/agent-report-repository.ts';

/** Reports over an array, linking only the tasks it was told about. */
export class InMemoryAgentReports implements AgentReportRepository {
  private readonly tasks: readonly BenchTask[];
  private readonly reports: StoredAgentReport[] = [];

  constructor(tasks: readonly BenchTask[] = []) {
    this.tasks = tasks;
  }

  async store(draft: AgentReportDraft): Promise<AgentReportStoreResult> {
    const taken = this.reports.find(({ id }) => id === draft.id);
    if (taken?.workspaceId === draft.workspaceId) {
      return { kind: 'duplicate' };
    }
    const filed = this.reports.filter(
      (report) =>
        report.workspaceId === draft.workspaceId &&
        report.reportedBy === draft.reportedBy &&
        report.sessionId === draft.sessionId,
    );
    if (filed.length >= agentReportsPerSessionMax) {
      return { kind: 'report-limit' };
    }
    if (taken !== undefined) {
      return { kind: 'id-in-use' };
    }

    const { claimedTaskId, ...report } = draft;
    const own = this.tasks.find(
      (task) =>
        task.id === claimedTaskId &&
        task.workspaceId === draft.workspaceId &&
        task.principalId === draft.reportedBy,
    );
    this.reports.push({ ...report, taskId: own?.id ?? null });
    return { kind: 'created' };
  }

  all(): readonly StoredAgentReport[] {
    return this.reports;
  }
}
