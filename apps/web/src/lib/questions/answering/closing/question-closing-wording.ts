import type { QuestionClosedState } from '#lib/questions/answering/question-answer-contracts.ts';
import { QuestionAnswerWording } from '#lib/questions/answering/draft/question-answer-wording.ts';

/** How a question that stopped needing an answer is told on its card. */
export interface QuestionClosingLine {
  kind: 'terminal' | 'elsewhere' | 'withdrawn' | 'ended' | 'away-off';
  line: string;
  tone: 'ok' | 'muted' | 'warn';
  /** Whether nobody is waiting on the question any more, so it reads as struck through. False when it was answered, and the answer stands. */
  nobodyWaiting: boolean;
}

/** The status line for each way a question can close. */
export class QuestionClosingWording {
  static readonly MOVE_ON = 'Move on';
  static readonly CLOSE_STACK = 'Done';

  /** `agent` is who asked, as the card names them. `reason` comes with `question.closed` only. */
  static of(props: {
    closed: QuestionClosedState;
    reason: 'away-off' | 'agent' | null;
    agent: string;
  }): QuestionClosingLine {
    const { closed, agent } = props;

    if (closed.outcome === 'cancelled') {
      return {
        kind: 'ended',
        line: `${agent}'s session ended before you answered.`,
        tone: 'muted',
        nobodyWaiting: true,
      };
    }
    if (closed.outcome === 'withdrawn' && props.reason === 'away-off') {
      return {
        kind: 'away-off',
        line: `Back to the terminal: you switched "I'm away" off.`,
        tone: 'warn',
        nobodyWaiting: true,
      };
    }
    if (closed.outcome === 'withdrawn') {
      return {
        kind: 'withdrawn',
        line: `${agent} withdrew this question.`,
        tone: 'muted',
        nobodyWaiting: true,
      };
    }
    if (closed.answeredIn === 'dash') {
      return {
        kind: 'elsewhere',
        line: QuestionClosingWording.elsewhere(closed),
        tone: 'ok',
        nobodyWaiting: false,
      };
    }
    return {
      kind: 'terminal',
      line: `${agent} got its answer in the terminal.`,
      tone: 'ok',
      nobodyWaiting: true,
    };
  }

  private static elsewhere(closed: QuestionClosedState): string {
    const winning = (closed.answers ?? [])
      .map((entry) => QuestionAnswerWording.picked(entry))
      .filter((text) => text !== '');
    return winning.length === 0
      ? 'Already answered on another device.'
      : `Already answered on another device: ${winning.join(' · ')}.`;
  }
}
