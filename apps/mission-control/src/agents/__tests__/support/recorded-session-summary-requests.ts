import type { AgentSessionState } from '#src/agents/contracts/agent-session.ts';
import type { SessionSummaryRequests } from '#src/agents/services/session-summary-requests/session-summary-requests.ts';

/** Keeps every session summary a heartbeat asked for, and can be made to refuse them. */
export class RecordedSessionSummaryRequests implements SessionSummaryRequests {
  readonly requested: AgentSessionState[] = [];
  failure: Error | null = null;

  async request(props: { state: AgentSessionState }): Promise<void> {
    this.requested.push(props.state);
    if (this.failure !== null) {
      throw this.failure;
    }
  }
}
