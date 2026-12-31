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
      claimedTaskId: AgentReportDrafts.optionalText(payload.taskId),
      reporterName: props.reporterName,
      harness: payload.harness,
      sessionId: AgentReportDrafts.text(payload.sessionId),
      agentId: AgentReportDrafts.optionalText(payload.agentId),
      agentType: AgentReportDrafts.optionalText(payload.agentType),
      repository: AgentReportDrafts.optionalText(payload.repository),
      kind: payload.kind,
      area: AgentReportDrafts.text(payload.area),
      component: AgentReportDrafts.optionalText(payload.component),
      summary: AgentReportDrafts.text(payload.summary),
      details: AgentReportDrafts.text(payload.details),
      workaround: AgentReportDrafts.optionalText(payload.workaround),
      suggestion: AgentReportDrafts.optionalText(payload.suggestion),
      dashHooksVersion: AgentReportDrafts.optionalText(
        payload.dashHooksVersion,
      ),
      benchName: bench?.name ?? null,
      daemonVersion: bench?.info?.daemonVersion ?? null,
      sandbox: AgentReportDrafts.optionalText(payload.sandbox),
      writtenAt: new Date(message.emittedAt),
    };
  }

  private static text(value: string): string {
    return value.replaceAll('\0', '');
  }

  private static optionalText(value: string | undefined): string | null {
    return value === undefined ? null : AgentReportDrafts.text(value);
  }
}
