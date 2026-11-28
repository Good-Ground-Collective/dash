import { z } from 'zod';

import type { AgentSessionState } from '#src/agents/contracts/agent-session.ts';
import type { NeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { NeedsYouDecision } from '#src/agents/services/needs-you-triage/needs-you-triage-rule.ts';
import { needsYouTriageRules } from '#src/agents/services/needs-you-triage/needs-you-triage-rules.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';

const rulesNeedsYouTriagePropsSchema = z.object({
  repository: z.custom<NeedsYouItemRepository>(),
  liveEvents: z.custom<LiveEvents>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
});

/** What a lost session did to its Needs you items, held until the change has committed. `ownerUserId` is the person who owns the reporting service account, or `null` once that account is gone. */
export interface SessionLostOutcome {
  ownerUserId: string | null;
  resolved: NeedsYouItem[];
  opened: NeedsYouItem | null;
}

export interface NeedsYouTriage {
  /** Runs every rule over the state a heartbeat moved forward, opens and resolves items to match, and publishes `needs-you.opened` and `needs-you.resolved` for each to the person who owns the reporting service account. */
  triage(state: AgentSessionState): Promise<void>;
  /** Resolves every open item of the session whose own row the watchdog just marked lost and opens one `stopped_responding` item for it, on `transaction` when given, and answers what changed without publishing it. */
  sessionLost(props: {
    state: AgentSessionState;
    transaction: DatabaseExecutor | null;
  }): Promise<SessionLostOutcome>;
  /** Publishes `needs-you.resolved` for each item `sessionLost` resolved and `needs-you.opened` for the one it opened, once they have committed. */
  announceSessionLost(outcome: SessionLostOutcome): void;
}

export class RulesNeedsYouTriage implements NeedsYouTriage {
  private readonly repository: NeedsYouItemRepository;
  private readonly liveEvents: LiveEvents;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;

  constructor(props: z.input<typeof rulesNeedsYouTriagePropsSchema>) {
    const parsed = rulesNeedsYouTriagePropsSchema.parse(props);
    this.repository = parsed.repository;
    this.liveEvents = parsed.liveEvents;
    this.principals = parsed.principals;
  }

  async triage(state: AgentSessionState): Promise<void> {
    for (const rule of needsYouTriageRules) {
      const decision = rule.decide(state);
      if (decision !== null) {
        await this.apply({ state, decision });
      }
    }
  }

  async sessionLost(props: {
    state: AgentSessionState;
    transaction: DatabaseExecutor | null;
  }): Promise<SessionLostOutcome> {
    const { state } = props;
    const transaction = props.transaction ?? undefined;
    const resolved = await this.repository.resolveSession({
      reportedBy: state.reportedBy,
      sessionId: state.sessionId,
      transaction,
    });
    const opened = await this.repository.open({
      reportedBy: state.reportedBy,
      sessionId: state.sessionId,
      agentId: null,
      question: null,
      kind: 'stopped_responding',
      transaction,
    });
    const ownerUserId = await this.ownerOf(state.reportedBy);
    return { ownerUserId, resolved, opened };
  }

  announceSessionLost(outcome: SessionLostOutcome): void {
    const { ownerUserId } = outcome;
    for (const item of outcome.resolved) {
      this.publish({ type: 'needs-you.resolved', ownerUserId, item });
    }
    if (outcome.opened !== null) {
      this.publish({
        type: 'needs-you.opened',
        ownerUserId,
        item: outcome.opened,
      });
    }
  }

  private async apply(props: {
    state: AgentSessionState;
    decision: NeedsYouDecision;
  }): Promise<void> {
    const { state, decision } = props;
    const ownerUserId = await this.ownerOf(state.reportedBy);

    if (decision.action === 'open') {
      const opened = await this.repository.open({
        reportedBy: state.reportedBy,
        sessionId: state.sessionId,
        agentId: state.agentId,
        question: decision.question,
        kind: 'needs_input',
      });
      if (opened !== null) {
        this.publish({ type: 'needs-you.opened', ownerUserId, item: opened });
      }
      return;
    }

    const resolved = await this.resolve({ state, scope: decision.scope });
    for (const item of resolved) {
      this.publish({ type: 'needs-you.resolved', ownerUserId, item });
    }
  }

  private async ownerOf(principalId: string): Promise<string | null> {
    const principal = await this.principals.find({ id: principalId });
    return principal?.ownerUserId ?? null;
  }

  private async resolve(props: {
    state: AgentSessionState;
    scope: 'row' | 'session' | 'stopped';
  }): Promise<NeedsYouItem[]> {
    switch (props.scope) {
      case 'session':
        return this.repository.resolveSession(props.state);
      case 'stopped':
        return this.repository.resolveStopped(props.state);
      case 'row':
        return this.repository.resolveOne(props.state);
    }
  }

  private publish(props: {
    type: 'needs-you.opened' | 'needs-you.resolved';
    ownerUserId: string | null;
    item: NeedsYouItem;
  }): void {
    if (props.ownerUserId === null) {
      return;
    }
    this.liveEvents.publish({
      type: props.type,
      audience: { kind: 'person', userId: props.ownerUserId },
      data: z.json().parse(props.item),
    });
  }
}
