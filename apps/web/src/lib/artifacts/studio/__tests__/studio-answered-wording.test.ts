import { describe, expect, it } from 'vitest';
import { StudioAnsweredWording } from '#lib/artifacts/studio/studio-answered-wording.ts';
import type { QuestionClosedState } from '#lib/questions/answering/question-answer-contracts.ts';

const answeredInDash: QuestionClosedState = {
  outcome: 'answered',
  answeredIn: 'dash',
  answers: [{ question: 'Which layout?', selected: ['B · Grouped by bench'] }],
};
const withdrawn: QuestionClosedState = {
  outcome: 'withdrawn',
  answeredIn: 'terminal',
};
const cancelled: QuestionClosedState = {
  outcome: 'cancelled',
  answeredIn: null,
};
const answeredInTerminal: QuestionClosedState = {
  outcome: 'answered',
  answeredIn: 'terminal',
};

describe('StudioAnsweredWording', () => {
  it('headlines each way a question closes by its own word, never Answered for one the agent took back', () => {
    expect(
      [answeredInDash, answeredInTerminal, withdrawn, cancelled].map(
        StudioAnsweredWording.heading,
      ),
    ).toEqual(['Answered', 'Answered', 'Withdrawn', 'Cancelled']);
  });

  it('says who answered: you in Dash, the terminal there, and nobody for a question that ended unanswered', () => {
    expect(StudioAnsweredWording.answeredBy(answeredInDash)).toBe('You');
    expect(StudioAnsweredWording.answeredBy(answeredInTerminal)).toBe(
      'In the terminal',
    );
    expect(StudioAnsweredWording.answeredBy(withdrawn)).toBeNull();
    expect(StudioAnsweredWording.answeredBy(cancelled)).toBeNull();
  });

  it('tells the line of each way a question closed', () => {
    expect(StudioAnsweredWording.line(answeredInDash)).toBe(
      'You answered this question and your agent has the answer.',
    );
    expect(StudioAnsweredWording.line(answeredInTerminal)).toBe(
      'Your agent got its answer in the terminal.',
    );
    expect(StudioAnsweredWording.line(withdrawn)).toBe(
      'Your agent withdrew this question.',
    );
    expect(StudioAnsweredWording.line(cancelled)).toBe(
      "Your agent's session ended before you answered.",
    );
  });

  it('says when it was answered, else when it closed, else nothing', () => {
    const now = new Date('2026-12-04T12:10:00.000Z');

    expect(
      StudioAnsweredWording.when({
        answeredAt: '2026-12-04T12:05:00.000Z',
        closedAt: '2026-12-04T12:06:00.000Z',
        now,
      }),
    ).toBe('5 minutes ago');
    expect(
      StudioAnsweredWording.when({
        answeredAt: null,
        closedAt: '2026-12-04T09:10:00.000Z',
        now,
      }),
    ).toBe('3 hours ago');
    expect(
      StudioAnsweredWording.when({ answeredAt: null, closedAt: null, now }),
    ).toBeNull();
  });

  it('lists what the answers chose', () => {
    expect(StudioAnsweredWording.chosen(answeredInDash)).toBe(
      'B · Grouped by bench',
    );
    expect(StudioAnsweredWording.chosen(withdrawn)).toBe('');
  });
});
