import { randomUUID } from 'node:crypto';

import {
  type AgentAnswer,
  agentAnswer,
} from '@good-ground-collective/agentic-communication-standards';

import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import type { QuestionAnswerRequest } from '#src/questions/contracts/question-answer-request.ts';
import { PermissionAsk } from '#src/questions/definitions/permission-ask/permission-ask.ts';
import {
  AnswerCountMismatchError,
  AnswerDecisionNotAskedError,
  AnswerDecisionRequiredError,
  AnswerLabelNotOfferedError,
  AnswerTooManyLabelsError,
} from '#src/questions/errors.ts';

/** The `agent.answer` Dash writes when a person answers in Dash. */
export class AgentAnswerEnvelopes {
  /** Checks the choices against what the question offered, and answers the envelope with a fresh id and the current UTC time. A permission ask is answered from `request.decision`: it carries `decision` and the matching `answers` for older readers, "Allow once" or "Deny" selected and the note as `other`. Rejects with `AnswerDecisionRequiredError` for a permission ask with no decision, `AnswerDecisionNotAskedError` for a decision on any other question, and `AnswerCountMismatchError`, `AnswerLabelNotOfferedError` or `AnswerTooManyLabelsError`. */
  static answeredInDash(props: {
    question: AgentQuestionRecord;
    request: QuestionAnswerRequest;
  }): AgentAnswer {
    const { permission } = props.question.message.payload;
    if (permission === undefined && props.request.decision !== undefined) {
      throw new AnswerDecisionNotAskedError();
    }
    if (permission !== undefined) {
      return AgentAnswerEnvelopes.envelope({
        question: props.question,
        answers: AgentAnswerEnvelopes.decided(props),
        decision: props.request.decision,
      });
    }

    const asked = props.question.message.payload.questions;
    if (props.request.answers.length !== asked.length) {
      throw new AnswerCountMismatchError({
        asked: asked.length,
        given: props.request.answers.length,
      });
    }

    const answers = asked.map((part, index) => {
      const given = props.request.answers[index];
      const selected = given?.selected ?? [];
      const offered = part.options.map((option) => option.label);
      for (const label of selected) {
        if (!offered.includes(label)) {
          throw new AnswerLabelNotOfferedError({
            label,
            question: part.question,
          });
        }
      }
      if (!part.multiSelect && selected.length > 1) {
        throw new AnswerTooManyLabelsError({ question: part.question });
      }

      const entry: AgentAnswer['payload']['answers'][number] = {
        question: part.question,
        selected,
      };
      if (given?.other !== undefined) {
        entry.other = given.other;
      }
      return entry;
    });

    return AgentAnswerEnvelopes.envelope({
      question: props.question,
      answers,
    });
  }

  /** The `answers` of a permission ask: its one question with the option the decision names and the note as `other`. */
  private static decided(props: {
    question: AgentQuestionRecord;
    request: QuestionAnswerRequest;
  }): AgentAnswer['payload']['answers'] {
    const { decision } = props.request;
    if (decision === undefined) {
      throw new AnswerDecisionRequiredError();
    }

    const [only, ...rest] = props.question.message.payload.questions;
    if (only === undefined || rest.length > 0) {
      throw new AnswerCountMismatchError({
        asked: rest.length + (only === undefined ? 0 : 1),
        given: 1,
      });
    }
    const entry: AgentAnswer['payload']['answers'][number] = {
      question: only.question,
      selected: [
        decision.behavior === 'allow'
          ? PermissionAsk.ALLOW_LABEL
          : PermissionAsk.DENY_LABEL,
      ],
    };
    if (decision.note !== undefined) {
      entry.other = decision.note;
    }
    return [entry];
  }

  private static envelope(props: {
    question: AgentQuestionRecord;
    answers: AgentAnswer['payload']['answers'];
    decision?: AgentAnswer['payload']['decision'];
  }): AgentAnswer {
    const payload: AgentAnswer['payload'] = {
      questionId: props.question.id,
      sessionId: props.question.message.payload.sessionId,
      outcome: 'answered',
      answeredIn: 'dash',
      answers: props.answers,
    };
    if (props.decision !== undefined) {
      payload.decision = props.decision;
    }
    return agentAnswer.schema.parse({
      schemaVersion: agentAnswer.version,
      kind: agentAnswer.kind,
      id: randomUUID(),
      emittedAt: new Date().toISOString(),
      payload,
    });
  }
}
