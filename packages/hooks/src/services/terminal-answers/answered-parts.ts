import type { AgentAnswer } from '@good-ground-collective/agentic-communication-standards';

import type { AskedQuestions } from '#src/services/dash-ask-router/asked-questions-schema.js';

const labelSeparator = ', ';
const maxOtherLength = 4_000;

/** Reads what the owner chose in the terminal against the options the question offered. */
export class AnsweredParts {
  /**
   * One entry per asked question, in order. Claude Code reports a chosen label and typed text the
   * same way, so a value is a choice only when it is a label the question offered. A multi-select
   * value that is no single label is a choice only when it splits on ", " into offered labels;
   * anything else is free text. A question with no value is skipped: `selected: []` and no `other`.
   */
  static from(
    asked: AskedQuestions,
    answers: Record<string, string>,
  ): AgentAnswer['payload']['answers'] {
    return asked.map((item) => {
      const value = answers[item.question];
      const labels = item.options.map((option) => option.label);

      if (value === undefined || value === '') {
        return { question: item.question, selected: [] };
      }
      if (labels.includes(value)) {
        return { question: item.question, selected: [value] };
      }

      const parts = value.split(labelSeparator);
      if (
        item.multiSelect === true &&
        parts.length <= 4 &&
        parts.every((part) => labels.includes(part))
      ) {
        return { question: item.question, selected: parts };
      }

      return {
        question: item.question,
        selected: [],
        other: value.slice(0, maxOtherLength),
      };
    });
  }
}
