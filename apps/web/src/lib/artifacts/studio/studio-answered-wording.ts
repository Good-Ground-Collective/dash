import type { PersonName } from '#lib/api/people/person-name-contracts.ts';
import type { QuestionClosedState } from '#lib/questions/answering/question-answer-contracts.ts';
import { QuestionAnswerWording } from '#lib/questions/answering/draft/question-answer-wording.ts';
import { QuestionClosingWording } from '#lib/questions/answering/closing/question-closing-wording.ts';
import { RelativeTime } from '#lib/github-feed/relative-time.ts';

/** How a question ended, who answered it in Dash and who is looking. */
interface AnsweredProps {
  closed: QuestionClosedState;
  answeredBy: PersonName | null;
  viewerId: string | null;
}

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

  /** The line under the heading. A question answered in Dash says who answered it; every other way it closed uses the closing line of a card. */
  static line(props: AnsweredProps): string {
    const { closed } = props;
    if (closed.outcome === 'answered' && closed.answeredIn === 'dash') {
      const person = StudioAnsweredWording.person(props);
      if (person === StudioAnsweredWording.YOU) {
        return 'You answered this question and your agent has the answer.';
      }
      return person === null
        ? 'This question was answered in Dash and the agent has the answer.'
        : `${person} answered this question and the agent has the answer.`;
    }
    return QuestionClosingWording.of({
      closed,
      reason: null,
      agent: StudioAnsweredWording.AGENT,
    }).line;
  }

  /** Who answered: “You” or the person’s name for a question answered in Dash, “In Dash” when nobody is named, and “In the terminal” for one answered there. `null` when nobody answered it. */
  static answeredBy(props: AnsweredProps): string | null {
    if (props.closed.outcome !== 'answered') return null;
    if (props.closed.answeredIn === 'terminal') {
      return StudioAnsweredWording.IN_TERMINAL;
    }
    return StudioAnsweredWording.person(props) ?? StudioAnsweredWording.IN_DASH;
  }

  /** “You” when the person is the viewer, otherwise their name, and `null` when nobody is named. */
  static person(props: {
    answeredBy: PersonName | null;
    viewerId: string | null;
  }): string | null {
    const { answeredBy, viewerId } = props;
    if (answeredBy === null) return null;
    return answeredBy.userId === viewerId
      ? StudioAnsweredWording.YOU
      : answeredBy.name;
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
