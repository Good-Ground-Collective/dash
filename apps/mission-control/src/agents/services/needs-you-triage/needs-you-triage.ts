import { z } from 'zod';

import type { AgentHeartbeatQuestion } from '#src/agents/contracts/agent-heartbeat.ts';
import type { AgentSessionState } from '#src/agents/contracts/agent-session.ts';
import type { NeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { NeedsYouDecision } from '#src/agents/services/needs-you-triage/needs-you-triage-rule.ts';
import { needsYouTriageRules } from '#src/agents/services/needs-you-triage/needs-you-triage-rules.ts';
import type {
  CancelledSessionQuestion,
  SessionQuestions,
} from '#src/agents/services/session-questions/session-questions.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';

const rulesNeedsYouTriagePropsSchema = z.object({
  repository: z.custom<NeedsYouItemRepository>(),
  liveEvents: z.custom<LiveEvents>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  questions: z.custom<SessionQuestions>(),
});

/** What a lost session did to its Needs you items, held until the change has committed. `reportedBy` is the reporting service account, whose owner is looked up only when the items are announced. `cancelled` holds the session's open questions, moved to cancelled in the same transaction, each of which `announceSessionLost` publishes as `question.closed`. */
export interface SessionLostOutcome {
  reportedBy: string;
  resolved: NeedsYouItem[];
  opened: NeedsYouItem | null;
  cancelled: CancelledSessionQuestion[];
}

/** What a heartbeat did to Needs you items, held until the heartbeat has committed. `reportedBy` is the reporting service account, whose owner is looked up only when the items are announced. `cancelled` holds the session's open questions, moved to cancelled in the same transaction when the heartbeat ends the session, each of which `announce` publishes as `question.closed`. */
export interface HeartbeatTriageOutcome {
  reportedBy: string;
  opened: NeedsYouItem[];
  resolved: NeedsYouItem[];
  cancelled: CancelledSessionQuestion[];
}

export interface NeedsYouTriage {
  /** Runs every rule over the state a heartbeat moved forward and opens and resolves items to match, on `transaction` when given, and answers what changed without publishing it. A heartbeat that is no longer asking leaves an item with an open agent question open. When the rules resolve the session's items because it ended, the session's open questions are moved to cancelled in the same transaction and returned in `cancelled`. */
  triage(props: {
    state: AgentSessionState;
    transaction: DatabaseExecutor | null;
  }): Promise<HeartbeatTriageOutcome>;
  /** Publishes `needs-you.resolved` for each item `triage` resolved and `needs-you.opened` for each it opened, and `question.closed` for each question it cancelled (`cancelled`), once they have committed, to the owner of the reporting service account. Looks nobody up when nothing changed, and publishes nothing when that account no longer exists. */
  announce(outcome: HeartbeatTriageOutcome): Promise<void>;
  /** Resolves the open items of the session whose own row the watchdog just marked lost and opens one `stopped_responding` item for it, on `transaction` when given, and answers what changed without publishing it. The session's own item that still has an open agent question is left open with its question, and holds the session's slot, so no `stopped_responding` item opens beside it; a subagent's asked item holds only that subagent's slot and does not block it. The session's other open questions are moved to cancelled in the same transaction and returned in `cancelled`. */
  sessionLost(props: {
    state: AgentSessionState;
    transaction: DatabaseExecutor | null;
  }): Promise<SessionLostOutcome>;
  /** Publishes `needs-you.resolved` for each item `sessionLost` resolved and `needs-you.opened` for the one it opened, and `question.closed` for each question it cancelled (`cancelled`), once they have committed, to the owner of the reporting service account. Looks nobody up when nothing changed, and publishes nothing when that account no longer exists. */
  announceSessionLost(outcome: SessionLostOutcome): Promise<void>;
}

export class RulesNeedsYouTriage implements NeedsYouTriage {
  private readonly repository: NeedsYouItemRepository;
  private readonly liveEvents: LiveEvents;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly questions: SessionQuestions;

  constructor(props: z.input<typeof rulesNeedsYouTriagePropsSchema>) {
    const parsed = rulesNeedsYouTriagePropsSchema.parse(props);
    this.repository = parsed.repository;
    this.liveEvents = parsed.liveEvents;
    this.principals = parsed.principals;
    this.questions = parsed.questions;
  }

  async triage(props: {
    state: AgentSessionState;
    transaction: DatabaseExecutor | null;
  }): Promise<HeartbeatTriageOutcome> {
    const { state } = props;
    const transaction = props.transaction ?? undefined;
    const outcome: HeartbeatTriageOutcome = {
      reportedBy: state.reportedBy,
      opened: [],
      resolved: [],
      cancelled: [],
    };
    if (state.agentId !== null) {
      await this.repository.lockParent({
        reportedBy: state.reportedBy,
        sessionId: state.sessionId,
        transaction,
      });
    }
    for (const rule of needsYouTriageRules) {
      const decision = rule.decide(state);
      if (decision !== null) {
        await this.apply({ state, decision, transaction, outcome });
      }
    }
    return outcome;
  }

  async announce(outcome: HeartbeatTriageOutcome): Promise<void> {
    if (
      outcome.resolved.length === 0 &&
      outcome.opened.length === 0 &&
      outcome.cancelled.length === 0
    ) {
      return;
    }
    const ownerUserId = await this.ownerOf(outcome.reportedBy);
    for (const item of outcome.resolved) {
      this.publish({ type: 'needs-you.resolved', ownerUserId, item });
    }
    for (const item of outcome.opened) {
      this.publish({ type: 'needs-you.opened', ownerUserId, item });
    }
    this.announceCancelled({ ownerUserId, cancelled: outcome.cancelled });
  }

  async sessionLost(props: {
    state: AgentSessionState;
    transaction: DatabaseExecutor | null;
  }): Promise<SessionLostOutcome> {
    const { state } = props;
    const transaction = props.transaction ?? undefined;
    const asked = await this.questions.askedItemIds({
      principalId: state.reportedBy,
      sessionId: state.sessionId,
      transaction: props.transaction,
    });
    const resolved = await this.repository.resolveSession({
      reportedBy: state.reportedBy,
      sessionId: state.sessionId,
      reason: 'session_lost',
      sparing: asked,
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
    const cancelled = await this.questions.cancel({
      principalId: state.reportedBy,
      sessionId: state.sessionId,
      sparing: asked,
      transaction: props.transaction,
    });
    return { reportedBy: state.reportedBy, resolved, opened, cancelled };
  }

  async announceSessionLost(outcome: SessionLostOutcome): Promise<void> {
    if (
      outcome.resolved.length === 0 &&
      outcome.opened === null &&
      outcome.cancelled.length === 0
    ) {
      return;
    }
    const ownerUserId = await this.ownerOf(outcome.reportedBy);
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
    this.announceCancelled({ ownerUserId, cancelled: outcome.cancelled });
  }

  private async apply(props: {
    state: AgentSessionState;
    decision: NeedsYouDecision;
    transaction: DatabaseExecutor | undefined;
    outcome: HeartbeatTriageOutcome;
  }): Promise<void> {
    const { state, decision, transaction, outcome } = props;

    if (decision.action === 'open') {
      await this.openRequest({ state, decision, transaction, outcome });
      return;
    }

    outcome.resolved.push(
      ...(await this.resolve({ state, decision, transaction })),
    );
    if (decision.scope === 'session') {
      outcome.cancelled.push(
        ...(await this.questions.cancel({
          principalId: state.reportedBy,
          sessionId: state.sessionId,
          transaction: transaction ?? null,
        })),
      );
    }
  }

  /** Opens the item for a question heartbeat. When the session or subagent's item is still open because the owner dismissed it, and this heartbeat asks something else, the dismissed item is resolved, unless a mailbox question is still open on it, and a new item opens in its place. */
  private async openRequest(props: {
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
      transaction,
    };

    let opened = await this.repository.open(request);
    if (opened === null) {
      const superseded = await this.supersedeDismissed({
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

  private async supersedeDismissed(props: {
    state: AgentSessionState;
    question: AgentHeartbeatQuestion | null;
    transaction: DatabaseExecutor | undefined;
  }): Promise<NeedsYouItem[]> {
    const { state, transaction } = props;
    const userId = await this.ownerOf(state.reportedBy);
    if (userId === null) {
      return [];
    }

    return this.repository.resolveDismissed({
      reportedBy: state.reportedBy,
      sessionId: state.sessionId,
      agentId: state.agentId,
      question: props.question,
      userId,
      sparing: await this.questions.askedItemIds({
        principalId: state.reportedBy,
        sessionId: state.sessionId,
        transaction: transaction ?? null,
      }),
      transaction,
    });
  }

  private announceCancelled(props: {
    ownerUserId: string | null;
    cancelled: CancelledSessionQuestion[];
  }): void {
    if (props.ownerUserId !== null && props.cancelled.length > 0) {
      this.questions.announce({
        ownerUserId: props.ownerUserId,
        cancelled: props.cancelled,
      });
    }
  }

  private async ownerOf(principalId: string): Promise<string | null> {
    const principal = await this.principals.find({ id: principalId });
    return principal?.ownerUserId ?? null;
  }

  private async resolve(props: {
    state: AgentSessionState;
    decision: Extract<NeedsYouDecision, { action: 'resolve' }>;
    transaction: DatabaseExecutor | undefined;
  }): Promise<NeedsYouItem[]> {
    const { state, decision, transaction } = props;
    const target = {
      reportedBy: state.reportedBy,
      sessionId: state.sessionId,
      reason: decision.reason,
      transaction,
    };
    switch (decision.scope) {
      case 'session':
        return this.repository.resolveSession(target);
      case 'stopped':
        return this.repository.resolveStopped(target);
      case 'row':
        return this.repository.resolveOne({
          ...target,
          agentId: state.agentId,
        });
      case 'unasked-row':
        return this.repository.resolveOne({
          ...target,
          agentId: state.agentId,
          sparing: await this.questions.askedItemIds({
            principalId: state.reportedBy,
            sessionId: state.sessionId,
            transaction: transaction ?? null,
          }),
        });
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
