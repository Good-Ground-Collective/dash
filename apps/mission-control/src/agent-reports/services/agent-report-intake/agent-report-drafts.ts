import type {
  AgentReportDraft,
  AgentReportMessage,
} from '#src/agent-reports/contracts/agent-report.ts';
import type { BenchState } from '#src/benches/contracts/bench-state.ts';

/** Turns a report an agent sent into the draft that is stored. Postgres text can't hold U+0000, so the draft keeps the sender's text without it: a report that carried one would otherwise fail its whole mailbox batch on every retry. */
export class AgentReportDrafts {
  /** The draft for `message`, sent to `workspaceId` by the key `principalId` names as `reporterName`. `bench` is what Mission Control knows of the sender's bench, or `null` for a key with none. */
  static of(props: {
    workspaceId: string;
    principalId: string;
    reporterName: string;
    bench: BenchState | null;
    message: AgentReportMessage;
  }): AgentReportDraft {
    const { message, bench } = props;
    const { payload } = message;

    return {
      id: message.id,
      workspaceId: props.workspaceId,
      reportedBy: props.principalId,
      claimedTaskId: AgentReportDrafts.optionalWithoutNul(payload.taskId),
      reporterName: props.reporterName,
      harness: payload.harness,
      sessionId: AgentReportDrafts.withoutNul(payload.sessionId),
      agentId: AgentReportDrafts.optionalWithoutNul(payload.agentId),
      agentType: AgentReportDrafts.optionalWithoutNul(payload.agentType),
      repository: AgentReportDrafts.optionalWithoutNul(payload.repository),
      kind: payload.kind,
      area: AgentReportDrafts.withoutNul(payload.area),
      component: AgentReportDrafts.optionalWithoutNul(payload.component),
      summary: AgentReportDrafts.withoutNul(payload.summary),
      details: AgentReportDrafts.withoutNul(payload.details),
      workaround: AgentReportDrafts.optionalWithoutNul(payload.workaround),
      suggestion: AgentReportDrafts.optionalWithoutNul(payload.suggestion),
      dashHooksVersion: AgentReportDrafts.optionalWithoutNul(
        payload.dashHooksVersion,
      ),
      benchName: bench?.name ?? null,
      daemonVersion: bench?.info?.daemonVersion ?? null,
      sandbox: AgentReportDrafts.optionalWithoutNul(payload.sandbox),
      writtenAt: new Date(message.emittedAt),
    };
  }

  private static withoutNul(value: string): string {
    return value.replaceAll('\0', '');
  }

  private static optionalWithoutNul(value: string | undefined): string | null {
    return value === undefined ? null : AgentReportDrafts.withoutNul(value);
  }
}
