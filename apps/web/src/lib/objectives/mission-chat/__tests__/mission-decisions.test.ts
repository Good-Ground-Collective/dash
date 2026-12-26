import { describe, expect, it } from 'vitest';
import type { ChatQuestion } from '#lib/api/tasks/task-chat-contracts.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import {
  NeedsYouItemKinds,
  type OpenQuestion,
} from '#lib/needs-you/needs-you-item-kinds.ts';
import { MissionDecisions } from '#lib/objectives/mission-chat/mission-decisions.ts';
import type { ClosedQuestion } from '#lib/questions/answering/closing/question-closings.ts';

const sessionId = 'mission-session';

class Samples {
  static chat(
    questionId: string,
    askedAt: string,
    status: ChatQuestion['status'] = 'open',
    text = 'Which layout, asked in the chat?',
  ): ChatQuestion {
    return {
      questionId,
      askedAt,
      status,
      header: 'Chat',
      text,
      answer: null,
    };
  }

  static card(
    questionId: string,
    askedAt: string,
    session = sessionId,
  ): OpenQuestion[] {
    return NeedsYouItemKinds.openQuestions(
      SampleNeedsYouItems.question({
        id: 'aaaaaaaa-0000-4000-8000-000000000001',
        openedAt: askedAt,
        sessionId: session,
        questionIds: [questionId],
      }),
    );
  }

  static waiting(props: {
    questions?: ChatQuestion[];
    asked?: OpenQuestion[];
    closed?: string[];
    sent?: string[];
    session?: string | null;
  }) {
    const closed: ClosedQuestion = {
      state: { outcome: 'answered', answeredIn: 'terminal' },
      reason: null,
      leaving: false,
    };
    return new MissionDecisions({
      questions: props.questions ?? [],
      asked: props.asked ?? [],
      sessionId: props.session === undefined ? sessionId : props.session,
      closings: {
        closing: (id) => (props.closed?.includes(id) ? closed : null),
        sentFromHere: (id) => props.sent?.includes(id) === true,
      },
    }).waiting;
  }
}

const early = '2026-12-06T09:00:00Z';
const later = '2026-12-06T10:00:00Z';

describe('MissionDecisions', () => {
  it('lists the chat’s open questions and its session’s others, oldest first', () => {
    const waiting = Samples.waiting({
      questions: [Samples.chat('newer', later)],
      asked: [
        ...Samples.card('subagent', early),
        ...Samples.card('newer', later),
      ],
    });

    expect(waiting.map(({ questionId }) => questionId)).toEqual([
      'subagent',
      'newer',
    ]);
    expect(waiting.map(({ header, text }) => [header, text])).toEqual([
      ['Layout', 'Which layout?'],
      ['Chat', 'Which layout, asked in the chat?'],
    ]);
  });

  it('leaves out another session’s questions, and all of them with no session', () => {
    const asked = Samples.card('other', early, 'another-session');

    expect(Samples.waiting({ asked })).toEqual([]);
    expect(
      Samples.waiting({ asked: Samples.card('one', early), session: null }),
    ).toEqual([]);
  });

  it('does not bring back a question the chat says has ended', () => {
    const waiting = Samples.waiting({
      questions: [Samples.chat('one', early, 'answered')],
      asked: Samples.card('one', early),
    });

    expect(waiting).toEqual([]);
  });
});

describe('MissionDecisions text', () => {
  it('shows the chat’s text for a question Needs you does not hold yet', () => {
    const waiting = Samples.waiting({
      questions: [Samples.chat('one', early)],
    });

    expect(waiting).toMatchObject([
      { questionId: 'one', text: 'Which layout, asked in the chat?' },
    ]);
  });

  it('takes the text from Needs you when the chat sends none', () => {
    const waiting = Samples.waiting({
      questions: [Samples.chat('one', early, 'open', '')],
      asked: Samples.card('one', early),
    });

    expect(waiting).toMatchObject([{ text: 'Which layout?' }]);
  });
});

describe('MissionDecisions closings', () => {
  it('drops a question closed elsewhere', () => {
    const waiting = Samples.waiting({
      questions: [Samples.chat('one', early)],
      asked: Samples.card('one', early),
      closed: ['one'],
    });

    expect(waiting).toEqual([]);
  });

  it('keeps a question being sent from this tab until Needs you lets it go', () => {
    const questions = [Samples.chat('one', early)];

    expect(
      Samples.waiting({
        questions,
        asked: Samples.card('one', early),
        sent: ['one'],
      }),
    ).toHaveLength(1);
    expect(Samples.waiting({ questions, sent: ['one'] })).toEqual([]);
  });
});
