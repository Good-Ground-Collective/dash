import { createContext } from 'svelte';

/** Opens the questions agents are waiting on from any page, at the card of `itemId` when it is given and otherwise at the newest. */
export interface QuestionStack {
  /** The element that had focus when the stack opened, which focus returns to once everything opened from it has closed. `null` when nothing had it. */
  readonly opener: HTMLElement | null;
  open(itemId?: string): void;
  close(): void;
}

/** The shell's one question stack, set by the root layout. */
export const [getQuestionStack, setQuestionStack] =
  createContext<QuestionStack>();
