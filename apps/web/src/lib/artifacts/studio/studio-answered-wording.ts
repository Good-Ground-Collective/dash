import type { QuestionClosedState } from '#lib/questions/answering/question-answer-contracts.ts';
import { QuestionAnswerWording } from '#lib/questions/answering/draft/question-answer-wording.ts';
import { QuestionClosingWording } from '#lib/questions/answering/closing/question-closing-wording.ts';
import { RelativeTime } from '#lib/github-feed/relative-time.ts';

/** The words of the page a question's Studio link shows once the question has closed. */
export class StudioAnsweredWording {
  static readonly AGENT = 'Your agent';
  static readonly HOME_LINK = 'Go to Home';
  static readonly BY_LABEL = 'Answered by';
  static readonly WHEN_LABEL = 'When';
  static readonly CHOSEN_LABEL = 'Chosen';
  static readonly YOU = 'You';
  static readonly IN_DASH = 'In Dash';
  static readonly IN_TERMINAL = 'In the terminal';

  /** “Answered”, “Withdrawn” or “Cancelled”: how the question ended, so a question the agent took back never reads as answered. */
  static heading(closed: QuestionClosedState): string {
    if (closed.outcome === 'withdrawn') return 'Withdrawn';
    if (closed.outcome === 'cancelled') return 'Cancelled';
    return 'Answered';
  }

  /** The line under the heading. A question answered here reads as the person's own answer; every other way it closed uses the closing line of a card. */
  static line(closed: QuestionClosedState): string {
    if (closed.outcome === 'answered' && closed.answeredIn === 'dash') {
      return 'You answered this question and your agent has the answer.';
    }
    return QuestionClosingWording.of({
      closed,
      reason: null,
      agent: StudioAnsweredWording.AGENT,
    }).line;
  }

  /** “You” for a question answered in Dash and “In the terminal” for one answered there. `null` when nobody answered it. */
  static answeredBy(closed: QuestionClosedState): string | null {
    if (closed.outcome !== 'answered') return null;
    return closed.answeredIn === 'terminal'
      ? StudioAnsweredWording.IN_TERMINAL
      : StudioAnsweredWording.YOU;
  }

  /** “5 minutes ago”, from when the person answered it or else when it stopped waiting. `null` when neither is known. */
  static when(props: {
    answeredAt: string | null;
    closedAt: string | null;
    now: Date;
  }): string | null {
    const at = props.answeredAt ?? props.closedAt;
    return at === null ? null : RelativeTime.since(new Date(at), props.now);
  }

  /** What the answers chose, one part per question, as “Dense table · Tool, Started”. Empty when the choice is not known. */
  static chosen(closed: QuestionClosedState): string {
    return (closed.answers ?? [])
      .map((entry) => QuestionAnswerWording.picked(entry))
      .filter((text) => text !== '')
      .join(' · ');
  }
}
