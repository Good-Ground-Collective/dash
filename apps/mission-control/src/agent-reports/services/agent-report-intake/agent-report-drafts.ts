import type {
  AgentReportDraft,
  AgentReportMessage,
} from '#src/agent-reports/contracts/agent-report.ts';
import type { BenchState } from '#src/benches/contracts/bench-state.ts';

/** Turns a report an agent sent into the draft that is stored. Postgres text can't hold U+0000, so the draft stores each one in the sender's text as U+FFFD: a report that carried one would otherwise fail its whole mailbox batch on every retry. */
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
      claimedTaskId: AgentReportDrafts.optionalWithReplacedNul(payload.taskId),
      reporterName: props.reporterName,
      harness: payload.harness,
      sessionId: AgentReportDrafts.withReplacedNul(payload.sessionId),
      agentId: AgentReportDrafts.optionalWithReplacedNul(payload.agentId),
      agentType: AgentReportDrafts.optionalWithReplacedNul(payload.agentType),
      repository: AgentReportDrafts.optionalWithReplacedNul(payload.repository),
      kind: payload.kind,
      area: AgentReportDrafts.withReplacedNul(payload.area),
      component: AgentReportDrafts.optionalWithReplacedNul(payload.component),
      summary: AgentReportDrafts.withReplacedNul(payload.summary),
      details: AgentReportDrafts.withReplacedNul(payload.details),
      workaround: AgentReportDrafts.optionalWithReplacedNul(payload.workaround),
      suggestion: AgentReportDrafts.optionalWithReplacedNul(payload.suggestion),
      dashHooksVersion: AgentReportDrafts.optionalWithReplacedNul(
        payload.dashHooksVersion,
      ),
      benchName: bench?.name ?? null,
      daemonVersion: bench?.info?.daemonVersion ?? null,
      sandbox: AgentReportDrafts.optionalWithReplacedNul(payload.sandbox),
      writtenAt: new Date(message.emittedAt),
    };
  }

  private static withReplacedNul(value: string): string {
    return value.replaceAll('\0', '\uFFFD');
  }

  private static optionalWithReplacedNul(
    value: string | undefined,
  ): string | null {
    return value === undefined
      ? null
      : AgentReportDrafts.withReplacedNul(value);
  }
}
