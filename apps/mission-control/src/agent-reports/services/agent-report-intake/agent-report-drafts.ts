import type {
  AgentReportDraft,
  AgentReportMessage,
} from '#src/agent-reports/contracts/agent-report.ts';
import type { BenchState } from '#src/benches/contracts/bench-state.ts';

/** Turns a report an agent sent into the draft that is stored. */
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
      claimedTaskId: payload.taskId ?? null,
      reporterName: props.reporterName,
      harness: payload.harness,
      sessionId: payload.sessionId,
      agentId: payload.agentId ?? null,
      agentType: payload.agentType ?? null,
      repository: payload.repository ?? null,
      kind: payload.kind,
      area: payload.area,
      component: payload.component ?? null,
      summary: payload.summary,
      details: payload.details,
      workaround: payload.workaround ?? null,
      suggestion: payload.suggestion ?? null,
      dashHooksVersion: payload.dashHooksVersion ?? null,
      benchName: bench?.name ?? null,
      daemonVersion: bench?.info?.daemonVersion ?? null,
      sandbox: payload.sandbox ?? null,
      writtenAt: new Date(message.emittedAt),
    };
  }
}
