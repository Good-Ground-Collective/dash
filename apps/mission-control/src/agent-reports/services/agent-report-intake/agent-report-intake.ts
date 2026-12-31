import { agentReportsPerSessionMax } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type {
  AgentReportMessage,
  AgentReportStoreResult,
} from '#src/agent-reports/contracts/agent-report.ts';
import type { AgentReportRepository } from '#src/agent-reports/repositories/agent-reports/agent-report-repository.ts';
import { AgentReportDrafts } from '#src/agent-reports/services/agent-report-intake/agent-report-drafts.ts';
import type { AgentReportIntakeResult } from '#src/agent-reports/services/agent-report-intake/agent-report-intake-result.ts';
import type { AgentCaller } from '#src/auth/contracts/service-account.ts';
import type { BenchState } from '#src/benches/contracts/bench-state.ts';
import type { BenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';

const storedAgentReportIntakePropsSchema = z.object({
  reports: z.custom<AgentReportRepository>(),
  benchStates: z.custom<Pick<BenchStateRepository, 'find'>>(),
});

export interface AgentReportIntake {
  /** Stores the report for the caller's workspace with the name and daemon version of the caller's bench, and answers `created`, or `duplicate` when that workspace already stored a report with its id. Answers `invalid` with `report-limit` when the session has filed as many reports as it may, and `id-in-use` when another workspace stored the id. */
  take(props: {
    caller: AgentCaller;
    reporterName: string;
    message: AgentReportMessage;
  }): Promise<AgentReportIntakeResult>;
}

/** Keeps the reports agents file in the repository. Nothing is announced and nobody is asked to act. */
export class StoredAgentReportIntake implements AgentReportIntake {
  private readonly reports: AgentReportRepository;
  private readonly benchStates: Pick<BenchStateRepository, 'find'>;

  constructor(props: z.input<typeof storedAgentReportIntakePropsSchema>) {
    const parsed = storedAgentReportIntakePropsSchema.parse(props);
    this.reports = parsed.reports;
    this.benchStates = parsed.benchStates;
  }

  async take(props: {
    caller: AgentCaller;
    reporterName: string;
    message: AgentReportMessage;
  }): Promise<AgentReportIntakeResult> {
    const stored = await this.reports.store(
      AgentReportDrafts.of({
        workspaceId: props.caller.workspaceId,
        principalId: props.caller.principalId,
        reporterName: props.reporterName,
        bench: await this.benchOf(props.caller),
        message: props.message,
      }),
    );
    return StoredAgentReportIntake.result(stored, props.message);
  }

  private async benchOf(caller: AgentCaller): Promise<BenchState | null> {
    return caller.account.kind === 'bench'
      ? this.benchStates.find({
          workspaceId: caller.workspaceId,
          benchId: caller.account.benchId,
        })
      : null;
  }

  private static result(
    stored: AgentReportStoreResult,
    message: AgentReportMessage,
  ): AgentReportIntakeResult {
    if (stored.kind === 'created' || stored.kind === 'duplicate') {
      return { outcome: stored.kind, reportId: message.id };
    }
    if (stored.kind === 'id-in-use') {
      return {
        outcome: 'invalid',
        reason: 'id-in-use',
        issues: [
          {
            path: 'id',
            message: 'Another workspace already stored a report with this id.',
          },
        ],
      };
    }
    return {
      outcome: 'invalid',
      reason: 'report-limit',
      issues: [
        {
          path: 'payload.sessionId',
          message: `At most ${String(agentReportsPerSessionMax)} reports are kept from one session, its sub-agents' included, and this one has filed them.`,
        },
      ],
    };
  }
}
