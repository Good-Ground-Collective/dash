import type {
  AgentAnswer,
  AgentQuestion,
} from '@good-ground-collective/agentic-communication-standards';

import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import { InMemoryQuestionReporters } from '#src/questions/__tests__/support/reporters/in-memory-question-reporters.ts';
import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import type {
  MarkDeliveredResult,
  QuestionTransitionResult,
  RecordQuestionResult,
} from '#src/questions/contracts/agent-question-results.ts';
import { InMemoryTicketMatches } from '#src/questions/__tests__/support/tickets/in-memory-ticket-matches.ts';
import type { AgentQuestionTicketMatch } from '#src/questions/contracts/agent-question-ticket-match.ts';
import { AgentQuestionWithdrawal } from '#src/questions/definitions/agent-question-withdrawal/agent-question-withdrawal.ts';
import type {
  AgentQuestionOutcome,
  AgentQuestionStatus,
} from '#src/questions/definitions/agent-question-status/agent-question-status.ts';
import type { AgentQuestionTickets } from '#src/questions/repositories/agent-question-tickets/agent-question-tickets.ts';
import type { AgentQuestionLinkRepository } from '#src/questions/repositories/agent-question-links/agent-question-link-repository.ts';
import { InMemorySessionHistory } from '#src/questions/__tests__/support/history/in-memory-session-history.ts';
import {
  agentQuestionClaimLimit,
  type AgentQuestionRepository,
} from '#src/questions/repositories/agent-questions/agent-question-repository.ts';

/** Agent questions held in memory, with the same rules as the Postgres repository. */
export class InMemoryAgentQuestions
  implements
    AgentQuestionRepository,
    AgentQuestionLinkRepository,
    AgentQuestionTickets
{
  private readonly stored = new Map<string, AgentQuestionRecord>();
  private readonly reporters: InMemoryQuestionReporters;

  constructor(
    props: ConstructorParameters<typeof InMemoryQuestionReporters>[0] = {},
  ) {
    this.reporters = new InMemoryQuestionReporters(props);
  }

  size(): number {
    return this.stored.size;
  }

  async record(props: {
    id: string;
    principalId: string;
    sessionId: string;
    agentId: string | null;
    needsYouItemId: string | null;
    message: AgentQuestion;
  }): Promise<RecordQuestionResult> {
    const existing = this.stored.get(props.id);
    if (existing !== undefined) {
      return existing.principalId === props.principalId
        ? { kind: 'existing', question: existing }
        : { kind: 'held_by_other_principal' };
    }

    const question: AgentQuestionRecord = {
      id: props.id,
      principalId: props.principalId,
      sessionId: props.sessionId,
      agentId: props.agentId,
      needsYouItemId: props.needsYouItemId,
      message: props.message,
      status: 'open',
      answer: null,
      answeredIn: null,
      answeredByUserId: null,
      openedAt: new Date(),
      answeredAt: null,
      deliveredAt: null,
      closedAt: null,
    };
    this.stored.set(props.id, question);
    return { kind: 'recorded', question };
  }

  async linkNeedsYouItem(props: {
    id: string;
    needsYouItemId: string;
  }): Promise<void> {
    const question = this.stored.get(props.id);
    if (question !== undefined) {
      this.stored.set(props.id, {
        ...question,
        needsYouItemId: props.needsYouItemId,
      });
    }
  }

  async find(id: string): Promise<AgentQuestionRecord | null> {
    return this.stored.get(id) ?? null;
  }

  async findInWorkspace(props: {
    id: string;
    workspaceId: string;
  }): Promise<AgentQuestionRecord | null> {
    return this.reporters.within(this.stored.get(props.id), props.workspaceId);
  }

  async listOpenForNeedsYouItem(
    needsYouItemId: string,
  ): Promise<AgentQuestionRecord[]> {
    return [...this.stored.values()]
      .filter(
        (question) =>
          question.needsYouItemId === needsYouItemId &&
          question.status === 'open',
      )
      .reverse()
      .toSorted((a, b) => b.openedAt.getTime() - a.openedAt.getTime());
  }

  readonly listForSession: AgentQuestionRepository['listForSession'] = async (
    props,
  ) =>
    InMemorySessionHistory.allQuestions({
      stored: this.stored.values(),
      ...props,
    });

  readonly listOpenForSession: AgentQuestionRepository['listOpenForSession'] =
    async (props) =>
      InMemorySessionHistory.openQuestions({
        stored: this.stored.values(),
        ...props,
      });

  async findLinked(props: {
    id: string;
    needsYouItemId: string;
  }): Promise<AgentQuestionRecord | null> {
    const question = this.stored.get(props.id);
    return question?.needsYouItemId === props.needsYouItemId ? question : null;
  }

  async hasOpenForNeedsYouItem(props: {
    needsYouItemId: string;
  }): Promise<boolean> {
    return [...this.stored.values()].some(
      (question) =>
        question.needsYouItemId === props.needsYouItemId &&
        question.status === 'open',
    );
  }

  /** Makes an account known as `name`, in `workspaceId`, as its `service_profile` row does for the Postgres repository. */
  knowReporter(props: {
    principalId: string;
    workspaceId: string;
    name: string;
  }): void {
    this.reporters.know(props);
  }

  async openForTicketRefs(props: {
    workspaceId: string;
    refs: ReadonlySet<string>;
  }): Promise<AgentQuestionTicketMatch[]> {
    return InMemoryTicketMatches.openFor({
      questions: this.stored.values(),
      reporters: this.reporters.all,
      ...props,
    });
  }

  async openAmong(props: {
    workspaceId: string;
    questionIds: readonly string[];
  }): Promise<Set<string>> {
    return InMemoryTicketMatches.openAmong({
      questions: this.stored,
      reporters: this.reporters.all,
      ...props,
    });
  }

  async findForPrincipal(
    id: string,
    principalId: string,
  ): Promise<AgentQuestionRecord | null> {
    const question = this.stored.get(id);
    return question?.principalId === principalId ? question : null;
  }

  async answer(
    id: string,
    answer: AgentAnswer,
    userId: string,
  ): Promise<QuestionTransitionResult> {
    return this.change(id, 'open', {
      status: 'answered',
      answer,
      answeredIn: 'dash',
      answeredByUserId: userId,
      answeredAt: new Date(),
    });
  }

  async close(
    id: string,
    outcome: AgentQuestionOutcome,
    answeredIn: 'terminal' | null,
    answer?: AgentAnswer,
  ): Promise<QuestionTransitionResult> {
    const now = new Date();
    return this.change(id, 'open', {
      status: outcome,
      answeredIn,
      answer: answer ?? null,
      answeredAt: outcome === 'answered' ? now : null,
      closedAt: now,
    });
  }

  async answerWithdrawn(
    id: string,
    answer: AgentAnswer,
  ): Promise<QuestionTransitionResult> {
    const question = this.stored.get(id);
    if (question !== undefined && !AgentQuestionWithdrawal.byAgent(question)) {
      return { kind: 'not_open', question };
    }

    const now = new Date();
    return this.change(id, 'withdrawn', {
      status: 'answered',
      answer,
      answeredAt: now,
      closedAt: now,
    });
  }

  async cancelSession(
    principalId: string,
    sessionId: string,
    _transaction?: DatabaseExecutor | undefined,
    sparing: readonly string[] = [],
  ): Promise<AgentQuestionRecord[]> {
    const cancelled: AgentQuestionRecord[] = [];
    for (const question of this.stored.values()) {
      const spared = sparing.includes(question.needsYouItemId ?? '');
      const result =
        question.principalId === principalId &&
        question.sessionId === sessionId &&
        !spared
          ? this.change(question.id, 'open', {
              status: 'cancelled',
              closedAt: new Date(),
            })
          : undefined;
      if (result?.kind === 'changed') {
        cancelled.push(result.question);
      }
    }
    return cancelled;
  }

  async claimAnswered(principalId: string): Promise<AgentQuestionRecord[]> {
    return [...this.stored.values()]
      .filter(
        (question) =>
          question.principalId === principalId &&
          question.status === 'answered' &&
          question.answeredIn === 'dash',
      )
      .sort(
        (left, right) =>
          (left.answeredAt?.getTime() ?? 0) -
            (right.answeredAt?.getTime() ?? 0) ||
          left.id.localeCompare(right.id),
      )
      .slice(0, agentQuestionClaimLimit);
  }

  async markDelivered(
    principalId: string,
    ids: readonly string[],
  ): Promise<MarkDeliveredResult> {
    const delivered: AgentQuestionRecord[] = [];
    const ignoredIds: string[] = [];
    for (const id of ids) {
      const question = this.stored.get(id);
      if (
        question?.principalId !== principalId ||
        question.status !== 'answered' ||
        question.answeredIn !== 'dash'
      ) {
        ignoredIds.push(id);
        continue;
      }

      const now = new Date();
      const changed = {
        ...question,
        status: 'delivered' as const,
        deliveredAt: now,
        closedAt: now,
      };
      this.stored.set(id, changed);
      delivered.push(changed);
    }
    return { delivered, ignoredIds };
  }

  private change(
    id: string,
    from: AgentQuestionStatus,
    changes: Partial<AgentQuestionRecord>,
  ): QuestionTransitionResult {
    const question = this.stored.get(id);
    if (question === undefined) {
      return { kind: 'not_found' };
    }
    if (question.status !== from) {
      return { kind: 'not_open', question };
    }

    const changed = { ...question, ...changes };
    this.stored.set(id, changed);
    return { kind: 'changed', question: changed };
  }
}
