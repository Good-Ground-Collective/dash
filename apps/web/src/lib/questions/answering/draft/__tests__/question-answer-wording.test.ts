import { describe, expect, it } from 'vitest';
import { QuestionAnswerWording } from '#lib/questions/answering/draft/question-answer-wording.ts';
import {
  Asking,
  layoutAndColumns,
} from '#lib/questions/answering/__tests__/support/asking.ts';

const { ask } = Asking.card();

describe('QuestionAnswerWording summary', () => {
  it('asks for both questions when none is answered', () => {
    expect(QuestionAnswerWording.summary({ ask, entries: [null, null] })).toBe(
      'Answer both questions to send',
    );
  });

  it('names the questions still missing', () => {
    expect(
      QuestionAnswerWording.summary({
        ask,
        entries: [{ selected: ['Dense table'] }, null],
      }),
    ).toBe('Still to answer: Columns');
  });

  it('says how many for a longer ask and what to do for a single question', () => {
    const four = {
      ...ask,
      questions: [...layoutAndColumns, ...layoutAndColumns],
    };
    const one = { ...ask, questions: [...layoutAndColumns.slice(0, 1)] };

    expect(
      QuestionAnswerWording.summary({
        ask: four,
        entries: [null, null, null, null],
      }),
    ).toBe('Answer all 4 questions to send');
    expect(QuestionAnswerWording.summary({ ask: one, entries: [null] })).toBe(
      'Answer the question to send',
    );
  });

  it('joins what each question picked once all are answered', () => {
    expect(
      QuestionAnswerWording.summary({
        ask,
        entries: [
          { selected: ['Dense table'] },
          { selected: ['Tool', 'Started'] },
        ],
      }),
    ).toBe('Dense table · Tool, Started');
  });

  it('quotes typed text and shortens a long one', () => {
    expect(
      QuestionAnswerWording.picked({ selected: ['Tool'], other: 'Owner' }),
    ).toBe('Tool, “Owner”');
    expect(
      QuestionAnswerWording.picked({
        selected: [],
        other: 'A list grouped by owner and then by age',
      }),
    ).toBe('“A list grouped by owner…”');
  });
});
