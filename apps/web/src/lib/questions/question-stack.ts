import { createContext } from 'svelte';

/** The card the stack opens at: the one of a question, or the first of an item. An item can carry several questions, so a caller that knows the question names it. */
export type QuestionStackStart = { questionId: string } | { itemId: string };

/** Opens the questions agents are waiting on from any page, at the card of `start` when it is given and otherwise at the newest. */
export interface QuestionStack {
  /** The element that had focus when the stack opened, which focus returns to once everything opened from it has closed. `null` when nothing had it. */
  readonly opener: HTMLElement | null;
  open(start?: QuestionStackStart): void;
  close(): void;
}

/** The shell's one question stack, set by the root layout. */
export const [getQuestionStack, setQuestionStack] =
  createContext<QuestionStack>();
