import { createContext } from 'svelte';

/** Opens the questions agents are waiting on from any page, at the card of `itemId` when it is given and otherwise at the newest. */
export interface QuestionStack {
  open(itemId?: string): void;
  close(): void;
}

/** The shell's one question stack, set by the root layout. */
export const [getQuestionStack, setQuestionStack] =
  createContext<QuestionStack>();
