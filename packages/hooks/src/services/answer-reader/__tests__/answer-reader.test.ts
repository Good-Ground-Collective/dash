import { describe, expect, it } from 'vitest';

import { AnswerFiles } from '#src/__tests__/support/answer-files/answer-files.js';
import { UnreadableAnswerError } from '#src/errors.js';
import { AnswerReader } from '#src/services/answer-reader/answer-reader.js';

const file = '/mailbox/session-a/inbox/answer.json';
const otherQuestionId = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c99';

describe('AnswerReader', () => {
  it('returns the payload of an agent.answer for the question', () => {
    const answer = AnswerReader.read({
      questionId: AnswerFiles.QUESTION_ID,
      file,
      content: AnswerFiles.ANSWER,
    });

    expect(answer).toEqual({
      questionId: AnswerFiles.QUESTION_ID,
      sessionId: 'session-a',
      outcome: 'answered',
      answeredIn: 'dash',
      answers: [{ question: 'Proceed?', selected: ['Yes'] }],
    });
  });

  it.each([
    {
      title: 'is not JSON',
      questionId: AnswerFiles.QUESTION_ID,
      content: 'not json',
      detail: 'it is not JSON',
    },
    {
      title: 'is not an agent.answer',
      questionId: AnswerFiles.QUESTION_ID,
      content: JSON.stringify({ kind: 'agent.question' }),
      detail: 'it is not an agent.answer message',
    },
    {
      title: 'settles another question',
      questionId: otherQuestionId,
      content: AnswerFiles.ANSWER,
      detail: `it settles question ${AnswerFiles.QUESTION_ID}`,
    },
  ])(
    'names the file and the reason when the content $title',
    ({ questionId, content, detail }) => {
      expect(() => AnswerReader.read({ questionId, file, content })).toThrow(
        new UnreadableAnswerError({ file, detail }),
      );
    },
  );
});
