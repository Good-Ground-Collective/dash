import type { AgentSessionState } from '#src/agents/contracts/agent-session.ts';

/** Where a finished turn is handed to be summarised. */
export interface SessionSummaryRequests {
  /** Queues the summary of the session's own latest `summary`, which the model writes later and off the heartbeat's path, and resolves once it is queued. */
  request(props: { state: AgentSessionState }): Promise<void>;
}
