import { z } from 'zod';

import type { AgentHeartbeatQuestion } from '#src/agents/contracts/agent-heartbeat.ts';
import type { AgentSessionState } from '#src/agents/contracts/agent-session.ts';
import type { NeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { HeartbeatTriageOutcome } from '#src/agents/services/needs-you-triage/needs-you-triage.ts';
import type { NeedsYouDecision } from '#src/agents/services/needs-you-triage/needs-you-triage-rule.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

const dismissedRequestSupersessionPropsSchema = z.object({
  repository: z.custom<NeedsYouItemRepository>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
});

/** Opening the item for a question heartbeat when the session's earlier request may have been dismissed from the owner's Needs you. */
export class DismissedRequestSupersession {
  private readonly repository: NeedsYouItemRepository;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;

  constructor(props: z.input<typeof dismissedRequestSupersessionPropsSchema>) {
    const parsed = dismissedRequestSupersessionPropsSchema.parse(props);
    this.repository = parsed.repository;
    this.principals = parsed.principals;
  }

  /** Opens the item for a question heartbeat into `outcome`. When the session or subagent's item is still open because it was dismissed from the owner's Needs you, and this heartbeat asks something else, the dismissed item is resolved, unless a mailbox question is still open on it, and a new item opens in its place. */
  async open(props: {
    state: AgentSessionState;
    decision: Extract<NeedsYouDecision, { action: 'open' }>;
    transaction: DatabaseExecutor | undefined;
    outcome: HeartbeatTriageOutcome;
  }): Promise<void> {
    const { state, decision, transaction, outcome } = props;
    const request = {
      reportedBy: state.reportedBy,
      sessionId: state.sessionId,
      agentId: state.agentId,
      question: decision.question,
      kind: 'needs_input' as const,
      workspaceId: state.workspaceId,
      transaction,
    };

    let opened = await this.repository.open(request);
    if (opened === null) {
      const superseded = await this.supersede({
        state,
        question: decision.question,
        transaction,
      });
      outcome.resolved.push(...superseded);
      if (superseded.length > 0) {
        opened = await this.repository.open(request);
      }
    }
    if (opened !== null) {
      outcome.opened.push(opened);
    }
  }

  private async supersede(props: {
    state: AgentSessionState;
    question: AgentHeartbeatQuestion | null;
    transaction: DatabaseExecutor | undefined;
  }): Promise<NeedsYouItem[]> {
    const { state, transaction } = props;
    const principal = await this.principals.find({
      id: state.reportedBy,
      transaction,
    });
    const userId = principal?.ownerUserId ?? null;
    if (userId === null) {
      return [];
    }

    return this.repository.resolveDismissed({
      reportedBy: state.reportedBy,
      sessionId: state.sessionId,
      agentId: state.agentId,
      question: props.question,
      userId,
      transaction,
    });
  }
}
