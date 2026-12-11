import { describe, expect, it } from 'vitest';
import type { QuestionClosedState } from '#lib/questions/answering/question-answer-contracts.ts';
import { QuestionClosingWording } from '#lib/questions/answering/closing/question-closing-wording.ts';

class Closing {
  static line(
    closed: QuestionClosedState,
    reason: 'away-off' | 'agent' | null = null,
  ) {
    return QuestionClosingWording.of({ closed, reason, agent: 'otter' });
  }
}

describe('QuestionClosingWording', () => {
  it('says the terminal got the answer', () => {
    expect(
      Closing.line({ outcome: 'answered', answeredIn: 'terminal' }),
    ).toEqual({
      kind: 'terminal',
      line: 'otter got its answer in the terminal.',
      tone: 'ok',
      nobodyWaiting: true,
    });
  });

  it('says the agent withdrew the question', () => {
    expect(
      Closing.line({ outcome: 'withdrawn', answeredIn: 'terminal' }, 'agent'),
    ).toMatchObject({
      kind: 'withdrawn',
      line: 'otter withdrew this question.',
    });
    expect(
      Closing.line({ outcome: 'withdrawn', answeredIn: null }),
    ).toMatchObject({
      kind: 'withdrawn',
      line: 'otter withdrew this question.',
    });
  });

  it('says the session ended when Dash cancelled the question', () => {
    expect(
      Closing.line({ outcome: 'cancelled', answeredIn: null }),
    ).toMatchObject({
      kind: 'ended',
      line: "otter's session ended before you answered.",
    });
  });

  it('says the question went back to the terminal when I’m away was switched off', () => {
    expect(
      Closing.line({ outcome: 'withdrawn', answeredIn: null }, 'away-off'),
    ).toMatchObject({
      kind: 'away-off',
      line: `Back to the terminal: you switched "I'm away" off.`,
      tone: 'warn',
    });
  });
});

describe('QuestionClosingWording answered elsewhere', () => {
  it('shows the winning answer of another device, with the answer still standing', () => {
    expect(
      Closing.line({
        outcome: 'answered',
        answeredIn: 'dash',
        answers: [
          { question: 'Which columns?', selected: ['Tool', 'Started'] },
        ],
      }),
    ).toEqual({
      kind: 'elsewhere',
      line: 'Already answered on another device: Tool, Started.',
      tone: 'ok',
      nobodyWaiting: false,
    });
  });

  it('still says another device answered when the answer is not known', () => {
    expect(Closing.line({ outcome: 'answered', answeredIn: 'dash' }).line).toBe(
      'Already answered on another device.',
    );
  });
});

describe('QuestionClosingWording moving on', () => {
  it('names the button for moving on, and for closing the stack on the last card', () => {
    expect(QuestionClosingWording.MOVE_ON).toBe('Move on');
    expect(QuestionClosingWording.CLOSE_STACK).toBe('Done');
  });
});

describe('QuestionClosingWording for a permission ask', () => {
  const expired = {
    kind: 'expired',
    line: 'Expired: otter went back to the terminal prompt. Nothing was allowed.',
    tone: 'warn',
    nobodyWaiting: true,
  };

  class Permission {
    static line(
      closed: QuestionClosedState,
      reason: 'away-off' | 'agent' | null,
    ) {
      return QuestionClosingWording.of({
        closed,
        reason,
        agent: 'otter',
        permissionAsk: true,
      });
    }
  }

  it.each(['agent', null] as const)(
    'says Expired for a withdrawal with reason %s, whatever the time',
    (reason) => {
      expect(
        Permission.line({ outcome: 'withdrawn', answeredIn: null }, reason),
      ).toEqual(expired);
    },
  );

  it('says Expired for a withdrawal told by a 409, which carries no reason', () => {
    expect(
      Permission.line({ outcome: 'withdrawn', answeredIn: 'terminal' }, null),
    ).toEqual(expired);
  });

  it('keeps "I’m away" off as the reason', () => {
    expect(
      Permission.line({ outcome: 'withdrawn', answeredIn: null }, 'away-off'),
    ).toMatchObject({ kind: 'away-off' });
  });

  it('keeps its own line for a permission ask answered in the terminal or in Dash', () => {
    expect(
      Permission.line({ outcome: 'answered', answeredIn: 'terminal' }, null),
    ).toMatchObject({ kind: 'terminal' });
    expect(
      Permission.line({ outcome: 'answered', answeredIn: 'dash' }, null),
    ).toMatchObject({ kind: 'elsewhere' });
  });

  it('keeps its own line for a permission ask cancelled with the session', () => {
    expect(
      Permission.line({ outcome: 'cancelled', answeredIn: null }, null),
    ).toMatchObject({ kind: 'ended' });
  });

  it('words an expired card the same before and after Mission Control closes it', () => {
    expect(
      QuestionClosingWording.expired({ agent: 'otter', sendState: 'idle' }),
    ).toEqual(expired);
  });
});

describe('QuestionClosingWording while an answer is unsettled', () => {
  it.each(['sending', 'failed'] as const)(
    'says Expired without claiming the outcome while the send is %s',
    (sendState) => {
      const expired = QuestionClosingWording.expired({
        agent: 'otter',
        sendState,
      });

      expect(expired).toEqual({
        kind: 'expired',
        line: 'Expired: the time to answer ran out for otter.',
        tone: 'warn',
        nobodyWaiting: true,
      });
      expect(expired.line).not.toContain('Nothing was allowed');
    },
  );
});
