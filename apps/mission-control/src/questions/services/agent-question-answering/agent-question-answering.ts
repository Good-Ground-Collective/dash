import { DBOS } from '@dbos-inc/dbos-sdk';
import type { AgentAnswer } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import {
  NeedsYouEvent,
  type NeedsYouLiveEvent,
} from '#src/agents/contracts/needs-you-event.ts';
import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { ActionRecipients } from '#src/agents/definitions/action-recipients/action-recipients.ts';
import type { AgentItemFinder } from '#src/agents/repositories/needs-you-items/needs-you-item-lookup.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { LiveEventPublisher } from '#src/live/services/live-events/live-events.ts';
import type { QuestionDecisions } from '#src/memory/services/question-decisions/question-decisions.ts';
import {
  QuestionClosedEvent,
  type QuestionClosedLiveEvent,
} from '#src/questions/contracts/question-closed-event.ts';
import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import type { QuestionAnswerRequest } from '#src/questions/contracts/question-answer-request.ts';
import { PermissionAsk } from '#src/questions/definitions/permission-ask/permission-ask.ts';
import {
  PermissionAskNotYoursError,
  QuestionClosedError,
  QuestionExpiredError,
  QuestionNotFoundError,
} from '#src/questions/errors.ts';
import type { AgentQuestionLinkRepository } from '#src/questions/repositories/agent-question-links/agent-question-link-repository.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';
import type { AgentQuestionSettlementRepository } from '#src/questions/repositories/agent-question-settlement/agent-question-settlement-repository.ts';
import { AgentAnswerEnvelopes } from '#src/questions/services/agent-question-answering/agent-answer-envelopes.ts';
import type { QuestionAnswerers } from '#src/questions/services/question-answerers/question-answerers.ts';

const publishingAgentQuestionAnsweringPropsSchema = z.object({
  questions: z.custom<Pick<AgentQuestionRepository, 'answer'>>(),
  links: z.custom<Pick<AgentQuestionLinkRepository, 'findLinked'>>(),
  items: z.custom<Pick<AgentItemFinder, 'findAgentItem'>>(),
  settlement: z.custom<AgentQuestionSettlementRepository>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  liveEvents:
    z.custom<LiveEventPublisher<NeedsYouLiveEvent | QuestionClosedLiveEvent>>(),
  decisions: z.custom<QuestionDecisions>(),
  answerers: z.custom<QuestionAnswerers>(),
});

export interface AgentQuestionAnswering {
  /** Answers the question the person saw, `request.questionId`, asked under the Needs you item, as any member of `workspaceId`, or for a permission ask only as the agent's owner or whoever started the work, and answers the `agent.answer` that was stored. The first answer wins: the question moves to `answered` in Dash, its item resolves, `needs-you.resolved` and `question.closed` go to the agent's owner, and to the member when that is someone else, and each part marked `keepDecision` is kept as the member's decision. Rejects with `QuestionNotFoundError` for an item that does not exist, is not the workspace's or does not ask that question, `PermissionAskNotYoursError` for a permission ask the person may not answer, whatever state it is in and with nothing stored, `QuestionClosedError` when the question is no longer open, `QuestionExpiredError` when a permission ask is past its `expiresAt`, `AnswerDecisionRequiredError` or `AnswerDecisionNotAskedError` when a permission ask has no decision or another question has one, and `AnswerCountMismatchError`, `AnswerLabelNotOfferedError` or `AnswerTooManyLabelsError` when the choices do not fit what was asked. */
  answer(props: {
    itemId: string;
    userId: string;
    workspaceId: string;
    request: QuestionAnswerRequest;
  }): Promise<AgentAnswer>;
}

export class PublishingAgentQuestionAnswering implements AgentQuestionAnswering {
  private readonly questions: Pick<AgentQuestionRepository, 'answer'>;
  private readonly links: Pick<AgentQuestionLinkRepository, 'findLinked'>;
  private readonly items: Pick<AgentItemFinder, 'findAgentItem'>;
  private readonly settlement: AgentQuestionSettlementRepository;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly liveEvents: LiveEventPublisher<
    NeedsYouLiveEvent | QuestionClosedLiveEvent
  >;
  private readonly decisions: QuestionDecisions;
  private readonly answerers: QuestionAnswerers;

  constructor(
    props: z.input<typeof publishingAgentQuestionAnsweringPropsSchema>,
  ) {
    const parsed = publishingAgentQuestionAnsweringPropsSchema.parse(props);
    this.questions = parsed.questions;
    this.links = parsed.links;
    this.items = parsed.items;
    this.settlement = parsed.settlement;
    this.principals = parsed.principals;
    this.liveEvents = parsed.liveEvents;
    this.decisions = parsed.decisions;
    this.answerers = parsed.answerers;
  }

  async answer(props: {
    itemId: string;
    userId: string;
    workspaceId: string;
    request: QuestionAnswerRequest;
  }): Promise<AgentAnswer> {
    const item = await this.items.findAgentItem({
      id: props.itemId,
      workspaceId: props.workspaceId,
    });
    if (item === null) {
      throw new QuestionNotFoundError();
    }

    const question = await this.answerable({
      id: props.request.questionId,
      needsYouItemId: item.id,
      userId: props.userId,
      workspaceId: props.workspaceId,
    });

    const envelope = AgentAnswerEnvelopes.answeredInDash({
      question,
      request: props.request,
    });
    const result = await this.questions.answer(
      question.id,
      envelope,
      props.userId,
      props.workspaceId,
    );
    if (result.kind === 'not_found') {
      throw new QuestionNotFoundError();
    }
    if (result.kind === 'not_open') {
      throw new QuestionClosedError(result.question);
    }

    await this.keepDecisions({
      question: result.question,
      envelope,
      workspaceId: props.workspaceId,
      userId: props.userId,
    });
    await this.settle({
      item,
      userId: props.userId,
      workspaceId: props.workspaceId,
      envelope,
    });
    return envelope;
  }

  /** The question asked under the item, while it still takes an answer from the person. Who may answer is read from the stored question, never from the request. */
  private async answerable(props: {
    id: string;
    needsYouItemId: string;
    userId: string;
    workspaceId: string;
  }): Promise<AgentQuestionRecord> {
    const question = await this.links.findLinked({
      id: props.id,
      needsYouItemId: props.needsYouItemId,
      workspaceId: props.workspaceId,
    });
    if (question === null) {
      throw new QuestionNotFoundError();
    }
    const allowed = await this.answerers.mayAnswer({
      userId: props.userId,
      workspaceId: props.workspaceId,
      principalId: question.principalId,
      sessionId: question.sessionId,
      asksPermission: question.message.payload.permission !== undefined,
    });
    if (!allowed) {
      throw new PermissionAskNotYoursError();
    }
    if (question.status !== 'open') {
      throw new QuestionClosedError(question);
    }
    if (PermissionAsk.hasExpired(question.message, new Date())) {
      throw new QuestionExpiredError();
    }
    return question;
  }

  /** Keeps the parts marked `keepDecision` as decisions. The answer is already stored, so a failure here is logged and not raised, and answering again is not possible, so a part that failed is not retried. */
  private async keepDecisions(props: {
    question: AgentQuestionRecord;
    envelope: AgentAnswer;
    workspaceId: string;
    userId: string;
  }): Promise<void> {
    try {
      await this.decisions.keepFromAnswer({
        questionId: props.question.id,
        message: props.question.message,
        answers: props.envelope.payload.answers,
        workspaceId: props.workspaceId,
        ownerUserId: props.userId,
        answeredIn: 'dash',
      });
    } catch (error) {
      DBOS.logger.warn(
        `Could not keep the decisions of an answered question: ${String(error)}`,
      );
    }
  }

  /** Resolves the item the answer was given under once it is still unresolved and no other question linked to it is open, and tells the agent's owner and the member who answered that the question closed. The answer is already stored, so a failure here is logged and not raised. */
  private async settle(props: {
    item: AgentNeedsYouItem;
    userId: string;
    workspaceId: string;
    envelope: AgentAnswer;
  }): Promise<void> {
    try {
      const resolved = await this.settlement.resolveWhenNothingIsAsked(
        props.item,
        props.workspaceId,
      );
      const principal = await this.principals.find({
        id: props.item.reportedBy,
      });
      const recipients = ActionRecipients.of({
        ownerUserId: principal?.ownerUserId,
        actorUserId: props.userId,
      });

      for (const userId of recipients) {
        this.announce({ ...props, userId, resolved });
      }
    } catch (error) {
      DBOS.logger.warn(
        `Could not settle the item of an answered question: ${String(error)}`,
      );
    }
  }

  private announce(props: {
    item: AgentNeedsYouItem;
    resolved: AgentNeedsYouItem[];
    userId: string;
    workspaceId: string;
    envelope: AgentAnswer;
  }): void {
    const { userId, workspaceId } = props;
    for (const item of props.resolved) {
      this.liveEvents.publish(
        NeedsYouEvent.of({
          type: 'needs-you.resolved',
          userId,
          workspaceId,
          item,
        }),
      );
    }
    this.liveEvents.publish(
      QuestionClosedEvent.of({
        userId,
        workspaceId,
        questionId: props.envelope.payload.questionId,
        sessionId: props.envelope.payload.sessionId,
        needsYouItemId: props.item.id,
        outcome: 'answered',
        answeredIn: 'dash',
        reason: null,
        answers: props.envelope.payload.answers,
      }),
    );
  }
}
