import {
  agentAnswer,
  type AgentAnswer,
} from '@good-ground-collective/agentic-communication-standards';

import { UnreadableAnswerError } from '#src/errors.js';

/** Reads the text of an answer file as the `agent.answer` of one question. */
export class AnswerReader {
  /** Throws `UnreadableAnswerError` when the text is not JSON, is not an `agent.answer`, or settles a different question. */
  static read(props: {
    questionId: string;
    file: string;
    content: string;
  }): AgentAnswer['payload'] {
    const { questionId, file, content } = props;
    let json: unknown;

    try {
      json = JSON.parse(content);
    } catch {
      throw new UnreadableAnswerError({ file, detail: 'it is not JSON' });
    }

    const parsed = agentAnswer.schema.safeParse(json);

    if (!parsed.success) {
      throw new UnreadableAnswerError({
        file,
        detail: 'it is not an agent.answer message',
      });
    }
    if (parsed.data.payload.questionId !== questionId) {
      throw new UnreadableAnswerError({
        file,
        detail: `it settles question ${parsed.data.payload.questionId}`,
      });
    }

    return parsed.data.payload;
  }
}
