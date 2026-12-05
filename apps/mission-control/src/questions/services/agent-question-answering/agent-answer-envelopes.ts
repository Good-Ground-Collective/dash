import { randomUUID } from 'node:crypto';

import {
  type AgentAnswer,
  agentAnswer,
} from '@good-ground-collective/agentic-communication-standards';

import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import type { QuestionAnswerRequest } from '#src/questions/contracts/question-answer-request.ts';
import {
  AnswerCountMismatchError,
  AnswerLabelNotOfferedError,
  AnswerTooManyLabelsError,
} from '#src/questions/errors.ts';

/** The `agent.answer` Dash writes when a person answers in Dash. */
export class AgentAnswerEnvelopes {
  /** Checks the choices against what the question offered, and answers the envelope with a fresh id and the current UTC time. Rejects with `AnswerCountMismatchError`, `AnswerLabelNotOfferedError` or `AnswerTooManyLabelsError`. */
  static answeredInDash(props: {
    question: AgentQuestionRecord;
    request: QuestionAnswerRequest;
  }): AgentAnswer {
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

    return agentAnswer.schema.parse({
      schemaVersion: agentAnswer.version,
      kind: agentAnswer.kind,
      id: randomUUID(),
      emittedAt: new Date().toISOString(),
      payload: {
        questionId: props.question.id,
        sessionId: props.question.message.payload.sessionId,
        outcome: 'answered',
        answeredIn: 'dash',
        answers,
      },
    });
  }
}
