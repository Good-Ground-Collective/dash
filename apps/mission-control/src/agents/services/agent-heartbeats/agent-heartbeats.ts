import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type {
  AgentHeartbeatBatchItem,
  AgentHeartbeatBatchResult,
  AgentHeartbeatMessage,
  AgentHeartbeatReport,
} from '#src/agents/contracts/agent-heartbeat.ts';
import type { AgentSessionState } from '#src/agents/contracts/agent-session.ts';
import { AgentMismatchError } from '#src/agents/errors.ts';
import type { AgentHeartbeatRepository } from '#src/agents/repositories/agent-heartbeats/agent-heartbeat-repository.ts';
import type { AgentCaller } from '#src/auth/contracts/service-account.ts';
import type {
  HeartbeatTriageOutcome,
  NeedsYouTriage,
} from '#src/agents/services/needs-you-triage/needs-you-triage.ts';
import type { SessionSummaryRequests } from '#src/agents/services/session-summary-requests/session-summary-requests.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';

const callerCheckedAgentHeartbeatsPropsSchema = z.object({
  repository: z.custom<AgentHeartbeatRepository>(),
  liveEvents: z.custom<LiveEvents>(),
  triage: z.custom<NeedsYouTriage>(),
  summaries: z.custom<SessionSummaryRequests>(),
});

export interface AgentHeartbeats {
  /** Stores a heartbeat as `reporterName` and moves the caller's session state forward. An agent key may report only as its own agent name. A bench key may report any name, including one that also has an agent account: agents aren't registered to benches yet, and the stored `benchId` tells the two apart. */
  report(props: {
    caller: AgentCaller;
    reporterName: string;
    message: AgentHeartbeatMessage;
  }): Promise<AgentHeartbeatReport>;
  /** Stores each valid heartbeat in order, as `report` does, and answers one result per item. The caller check applies to the whole batch. */
  reportBatch(props: {
    caller: AgentCaller;
    reporterName: string;
    items: AgentHeartbeatBatchItem[];
  }): Promise<AgentHeartbeatBatchResult[]>;
}

/** Publishes `agent.session.updated` each time a heartbeat moves a session or subagent forward. Needs you is triaged in the heartbeat's own transaction, so a triage failure rolls the heartbeat back for the sender's retry, and its events are published once the transaction has committed. */
export class CallerCheckedAgentHeartbeats implements AgentHeartbeats {
  private readonly repository: AgentHeartbeatRepository;
  private readonly liveEvents: LiveEvents;
  private readonly triage: NeedsYouTriage;
  private readonly summaries: SessionSummaryRequests;

  constructor(props: z.input<typeof callerCheckedAgentHeartbeatsPropsSchema>) {
    const parsed = callerCheckedAgentHeartbeatsPropsSchema.parse(props);
    this.repository = parsed.repository;
    this.liveEvents = parsed.liveEvents;
    this.triage = parsed.triage;
    this.summaries = parsed.summaries;
  }

  async report(props: {
    caller: AgentCaller;
    reporterName: string;
    message: AgentHeartbeatMessage;
  }): Promise<AgentHeartbeatReport> {
    CallerCheckedAgentHeartbeats.checkCaller(props);
    return this.store(props);
  }

  async reportBatch(props: {
    caller: AgentCaller;
    reporterName: string;
    items: AgentHeartbeatBatchItem[];
  }): Promise<AgentHeartbeatBatchResult[]> {
    CallerCheckedAgentHeartbeats.checkCaller(props);

    const results: AgentHeartbeatBatchResult[] = [];
    for (const item of props.items) {
      results.push(
        item.valid
          ? await this.store({ ...props, message: item.message })
          : { outcome: 'invalid', issues: item.issues },
      );
    }
    return results;
  }

  private async store(props: {
    caller: AgentCaller;
    reporterName: string;
    message: AgentHeartbeatMessage;
  }): Promise<AgentHeartbeatReport> {
    const { account } = props.caller;
    const triaged: HeartbeatTriageOutcome[] = [];
    const recorded = await this.repository.record(
      {
        reporterName: props.reporterName,
        benchId: account.kind === 'bench' ? account.benchId : null,
        reportedBy: props.caller.principalId,
        hue: props.caller.hue,
        message: props.message,
      },
      async ({ state, transaction }) => {
        triaged.push(await this.triage.triage({ state, transaction }));
      },
    );

    if (recorded.session !== null) {
      this.liveEvents.publish({
        type: 'agent.session.updated',
        audience: { kind: 'workspace' },
        data: z.json().parse(recorded.session),
      });
      await this.requestSummary(recorded.session);
    }
    for (const outcome of triaged) {
      try {
        await this.triage.announce(outcome);
      } catch (error) {
        DBOS.logger.warn(
          `Could not announce committed heartbeat Needs you changes: ${String(error)}`,
        );
      }
    }
    return { outcome: recorded.outcome, heartbeat: recorded.heartbeat };
  }

  /** Queues a summary when the heartbeat ended a session's own turn: `complete`, or `waiting` on background work, with something to summarise. A failure to queue is logged, never thrown, so it can't fail a heartbeat that has already committed. */
  private async requestSummary(state: AgentSessionState): Promise<void> {
    const finishedTurn =
      state.agentId === null &&
      state.summary !== null &&
      (state.status === 'complete' || state.status === 'waiting');
    if (!finishedTurn) {
      return;
    }
    try {
      await this.summaries.request({ state });
    } catch (error) {
      DBOS.logger.warn(
        `Could not queue a session summary for a committed heartbeat: ${String(error)}`,
      );
    }
  }

  private static checkCaller(props: {
    caller: AgentCaller;
    reporterName: string;
  }): void {
    const { account } = props.caller;
    if (account.kind === 'agent' && account.agentName !== props.reporterName) {
      throw new AgentMismatchError({
        own: account.agentName,
        named: props.reporterName,
      });
    }
  }
}
