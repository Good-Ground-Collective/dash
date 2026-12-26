import { describe, expect, it } from 'vitest';
import type { PersonName } from '#lib/api/people/person-name-contracts.ts';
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

const viewerId = 'user-ada';
const ada: PersonName = { userId: viewerId, name: 'Ada' };
const grace: PersonName = { userId: 'user-grace', name: 'Grace' };

describe('StudioAnsweredWording', () => {
  it('headlines each way a question closes by its own word, never Answered for one the agent took back', () => {
    expect(
      [answeredInDash, answeredInTerminal, withdrawn, cancelled].map(
        StudioAnsweredWording.heading,
      ),
    ).toEqual(['Answered', 'Answered', 'Withdrawn', 'Cancelled']);
  });

  it('says who answered: you, a colleague by name, Dash when nobody is named, the terminal there, and nobody for a question that ended unanswered', () => {
    const by = (
      closed: QuestionClosedState,
      answeredBy: PersonName | null = ada,
    ) => StudioAnsweredWording.answeredBy({ closed, answeredBy, viewerId });

    expect([
      by(answeredInDash),
      by(answeredInDash, grace),
      by(answeredInDash, null),
      by(answeredInTerminal),
      by(withdrawn),
      by(cancelled),
    ]).toEqual(['You', 'Grace', 'In Dash', 'In the terminal', null, null]);
  });
});

describe('StudioAnsweredWording about a closed question', () => {
  it('tells the line of each way a question closed', () => {
    const line = (
      closed: QuestionClosedState,
      answeredBy: PersonName | null = ada,
    ) => StudioAnsweredWording.line({ closed, answeredBy, viewerId });

    expect([
      line(answeredInDash),
      line(answeredInDash, grace),
      line(answeredInDash, null),
      line(answeredInTerminal),
      line(withdrawn),
      line(cancelled),
    ]).toEqual([
      'You answered this question and your agent has the answer.',
      'Grace answered this question and the agent has the answer.',
      'This question was answered in Dash and the agent has the answer.',
      'Your agent got its answer in the terminal.',
      'Your agent withdrew this question.',
      "Your agent's session ended before you answered.",
    ]);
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
