import {
  agentAnswer,
  type AgentAnswer,
} from '@good-ground-collective/agentic-communication-standards';
import type { z } from 'zod';

import { jsonLineSchema } from '#src/contracts/json-line.js';
import { UnreadableAnswerError } from '#src/errors.js';

type SchemaIssue = z.core.$ZodIssue;

/** Reads the text of an answer file as the `agent.answer` of one question. */
export class AnswerReader {
  /** Throws `UnreadableAnswerError` when the text is not JSON, is not an `agent.answer`, or settles a different question. */
  static read(props: {
    questionId: string;
    file: string;
    content: string;
  }): AgentAnswer['payload'] {
    const { questionId, file, content } = props;
    const parsed = AnswerReader.answerFile(questionId).safeParse(content);

    if (!parsed.success) {
      throw new UnreadableAnswerError({
        file,
        detail: AnswerReader.detail(parsed.error.issues),
      });
    }

    return parsed.data.payload;
  }

  private static answerFile(questionId: string) {
    return jsonLineSchema.pipe(agentAnswer.schema).check((context) => {
      const settled = context.value.payload.questionId;

      if (settled !== questionId) {
        context.issues.push({
          code: 'custom',
          input: context.value,
          message: `it settles question ${settled}`,
          params: { settlesAnother: true },
        });
      }
    });
  }

  private static detail(issues: SchemaIssue[]): string {
    const [issue] = issues;
    const params = issue?.code === 'custom' ? issue.params : undefined;

    if (issue && params?.settlesAnother === true) {
      return issue.message;
    }

    return params?.notJson === true
      ? 'it is not JSON'
      : 'it is not an agent.answer message';
  }
}
