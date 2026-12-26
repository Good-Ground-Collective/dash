import type { NeedsYouAsk } from '#lib/needs-you/needs-you-ask-contracts.ts';

/** One option of a question, as a button that answers it. */
export interface StudioDecisionOption {
  /** Where the option sits in the question, which the draft picks it by. */
  position: number;
  label: string;
  description: string | null;
  recommended: boolean;
}

/** Which asks can be answered by pressing one of their options, and what those buttons are. */
export class StudioDecision {
  /** Whether one press answers the whole ask: one question, one pick, and no permission. */
  static takes(ask: Pick<NeedsYouAsk, 'questions' | 'permission'>): boolean {
    const [question, ...others] = ask.questions;
    return (
      ask.permission === undefined &&
      others.length === 0 &&
      question !== undefined &&
      !question.multiSelect &&
      question.options.length > 0
    );
  }

  static options(ask: Pick<NeedsYouAsk, 'questions'>): StudioDecisionOption[] {
    const question = ask.questions[0];
    return (question?.options ?? []).map((option, position) => ({
      position,
      label: option.label,
      description: option.description ?? null,
      recommended: option.label === question?.recommended,
    }));
  }
}
