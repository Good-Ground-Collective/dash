import type { NeedsYouAsk } from '#lib/needs-you/needs-you-ask-contracts.ts';
import type { QuestionAnswerEntry } from '#lib/questions/answering/question-answer-contracts.ts';

const otherPreviewLength = 24;

/** The words the answer bar of a question card shows while it is being answered. */
export class QuestionAnswerWording {
  static readonly SEND_FAILED = "Couldn't send. Your answer is kept.";

  /** The picks so far as “Dense table · Tool, Started”, one part per question, or what is still missing: “Answer both questions to send”. `entries` holds one slot per question, `null` for one with no answer yet. */
  static summary(props: {
    ask: NeedsYouAsk;
    entries: readonly (QuestionAnswerEntry | null)[];
  }): string {
    const { questions } = props.ask;
    const missing = questions.filter((_, index) => !props.entries[index]);

    if (missing.length === 0) {
      return props.entries
        .flatMap((entry) =>
          entry === null ? [] : [QuestionAnswerWording.picked(entry)],
        )
        .join(' · ');
    }
    if (questions.length === 1) return 'Answer the question to send';
    if (missing.length === questions.length) {
      return questions.length === 2
        ? 'Answer both questions to send'
        : `Answer all ${String(questions.length)} questions to send`;
    }
    return `Still to answer: ${missing.map((question) => question.header).join(', ')}`;
  }

  /** What one entry chose, as “Tool, Started”; free text is quoted after the labels. */
  static picked(entry: QuestionAnswerEntry): string {
    const parts = [...entry.selected];
    if (entry.other !== undefined) {
      const text =
        entry.other.length > otherPreviewLength
          ? `${entry.other.slice(0, otherPreviewLength).trimEnd()}…`
          : entry.other;
      parts.push(`“${text}”`);
    }
    return parts.join(', ');
  }
}
