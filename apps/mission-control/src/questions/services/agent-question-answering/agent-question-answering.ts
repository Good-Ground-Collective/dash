import { DBOS } from '@dbos-inc/dbos-sdk';
import type { AgentAnswer } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import {
  NeedsYouEvent,
  type NeedsYouLiveEvent,
} from '#src/agents/contracts/needs-you-event.ts';
import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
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
  QuestionClosedError,
  QuestionExpiredError,
  QuestionNotFoundError,
  QuestionNotYoursError,
} from '#src/questions/errors.ts';
import type { AgentQuestionLinkRepository } from '#src/questions/repositories/agent-question-links/agent-question-link-repository.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';
import type { AgentQuestionSettlementRepository } from '#src/questions/repositories/agent-question-settlement/agent-question-settlement-repository.ts';
import { AgentAnswerEnvelopes } from '#src/questions/services/agent-question-answering/agent-answer-envelopes.ts';

const publishingAgentQuestionAnsweringPropsSchema = z.object({
  questions: z.custom<Pick<AgentQuestionRepository, 'answer'>>(),
  links: z.custom<Pick<AgentQuestionLinkRepository, 'findLinked'>>(),
  items: z.custom<Pick<AgentItemFinder, 'findAgentItemInAnyWorkspace'>>(),
  settlement: z.custom<AgentQuestionSettlementRepository>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  liveEvents:
    z.custom<LiveEventPublisher<NeedsYouLiveEvent | QuestionClosedLiveEvent>>(),
  decisions: z.custom<QuestionDecisions>(),
});

export interface AgentQuestionAnswering {
  /** Answers the question the person saw, `request.questionId`, asked under the Needs you item for the person whose service account reported it, and answers the `agent.answer` that was stored. The first answer wins: the question moves to `answered` in Dash, its item resolves, and `needs-you.resolved` and `question.closed` go to the owner, and each part marked `keepDecision` is kept as a decision. Rejects with `QuestionNotFoundError` for an item that does not exist or does not ask that question, `QuestionNotYoursError` for anyone but the owner, `QuestionClosedError` when the question is no longer open, `QuestionExpiredError` when a permission ask is past its `expiresAt`, `AnswerDecisionRequiredError` or `AnswerDecisionNotAskedError` when a permission ask has no decision or another question has one, and `AnswerCountMismatchError`, `AnswerLabelNotOfferedError` or `AnswerTooManyLabelsError` when the choices do not fit what was asked. */
  answer(props: {
    itemId: string;
    userId: string;
    request: QuestionAnswerRequest;
  }): Promise<AgentAnswer>;
}

export class PublishingAgentQuestionAnswering implements AgentQuestionAnswering {
  private readonly questions: Pick<AgentQuestionRepository, 'answer'>;
  private readonly links: Pick<AgentQuestionLinkRepository, 'findLinked'>;
  private readonly items: Pick<AgentItemFinder, 'findAgentItemInAnyWorkspace'>;
  private readonly settlement: AgentQuestionSettlementRepository;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly liveEvents: LiveEventPublisher<
    NeedsYouLiveEvent | QuestionClosedLiveEvent
  >;
  private readonly decisions: QuestionDecisions;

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
  }

  async answer(props: {
    itemId: string;
    userId: string;
    request: QuestionAnswerRequest;
  }): Promise<AgentAnswer> {
    const item = await this.items.findAgentItemInAnyWorkspace({
      id: props.itemId,
    });
    if (item === null) {
      throw new QuestionNotFoundError();
    }

    const principal = await this.principals.find({ id: item.reportedBy });
    if (principal?.ownerUserId !== props.userId) {
      throw new QuestionNotYoursError();
    }

    const question = await this.links.findLinked({
      id: props.request.questionId,
      needsYouItemId: item.id,
    });
    if (question === null) {
      throw new QuestionNotFoundError();
    }
    if (question.status !== 'open') {
      throw new QuestionClosedError(question);
    }

    if (PermissionAsk.hasExpired(question.message, new Date())) {
      throw new QuestionExpiredError();
    }

    const envelope = AgentAnswerEnvelopes.answeredInDash({
      question,
      request: props.request,
    });
    const result = await this.questions.answer(
      question.id,
      envelope,
      props.userId,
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
      workspaceId: principal.workspaceId,
      userId: props.userId,
    });
    await this.settle({
      item,
      userId: props.userId,
      workspaceId: principal.workspaceId,
      envelope,
    });
    return envelope;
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

  /** Tells the owner the question closed, and resolves the item the answer was given under once it is still unresolved and no other question linked to it is open. The answer is already stored, so a failure here is logged and not raised. */
  private async settle(props: {
    item: AgentNeedsYouItem;
    userId: string;
    workspaceId: string;
    envelope: AgentAnswer;
  }): Promise<void> {
    try {
      const resolved = await this.settlement.resolveWhenNothingIsAsked(
        props.item,
      );

      for (const item of resolved) {
        this.liveEvents.publish(
          NeedsYouEvent.of({
            type: 'needs-you.resolved',
            userId: props.userId,
            workspaceId: props.workspaceId,
            item,
          }),
        );
      }
      this.liveEvents.publish(
        QuestionClosedEvent.of({
          userId: props.userId,
          workspaceId: props.workspaceId,
          questionId: props.envelope.payload.questionId,
          sessionId: props.envelope.payload.sessionId,
          needsYouItemId: props.item.id,
          outcome: 'answered',
          answeredIn: 'dash',
          reason: null,
          answers: props.envelope.payload.answers,
        }),
      );
    } catch (error) {
      DBOS.logger.warn(
        `Could not settle the item of an answered question: ${String(error)}`,
      );
    }
  }
}
