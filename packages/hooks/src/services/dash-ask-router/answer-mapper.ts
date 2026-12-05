import {
  agentAnswer,
  type AgentAnswer,
} from '@good-ground-collective/agentic-communication-standards';

import { jsonLineSchema } from '#src/contracts/json-line.js';
import { UnreadableAnswerError } from '#src/errors.js';
import type { AskedQuestions } from '#src/services/dash-ask-router/asked-questions-schema.js';

/** What the hook prints so Claude Code runs `AskUserQuestion` with the answers already given. */
export interface DashAskOutput {
  hookSpecificOutput: {
    hookEventName: 'PreToolUse';
    permissionDecision: 'allow';
    permissionDecisionReason: string;
    updatedInput: { questions: unknown[]; answers: Record<string, string> };
  };
}

/** Reads the answer file Dash wrote and turns it into the `answers` of `AskUserQuestion`'s input. */
export class AnswerMapper {
  static output(
    questions: unknown[],
    answers: Record<string, string>,
  ): DashAskOutput {
    return {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        permissionDecisionReason: 'Answered in Dash',
        updatedInput: { questions, answers },
      },
    };
  }

  static read(
    questionId: string,
    outcome: { file: string; content: string },
  ): AgentAnswer['payload'] {
    const parsed = jsonLineSchema
      .pipe(agentAnswer.schema)
      .safeParse(outcome.content);

    if (!parsed.success || parsed.data.payload.questionId !== questionId) {
      throw new UnreadableAnswerError({
        file: outcome.file,
        detail: 'it is not an agent.answer for this question',
      });
    }

    return parsed.data.payload;
  }

  /** Each question's answer is the "Other" text, else the selected labels joined with a comma and a space. Questions match by text, falling back to order for an entry whose text matches no question. A skipped question has no entry. */
  static answers(
    asked: AskedQuestions,
    answer: AgentAnswer['payload'],
  ): Record<string, string> {
    return Object.fromEntries(
      asked.flatMap((item, index) => {
        const byOrder = answer.answers[index];
        const entry =
          answer.answers.find(({ question }) => question === item.question) ??
          (asked.some(({ question }) => question === byOrder?.question)
            ? undefined
            : byOrder);
        const text = entry?.other ?? entry?.selected.join(', ') ?? '';

        return text === '' ? [] : [[item.question, text] as const];
      }),
    );
  }
}
