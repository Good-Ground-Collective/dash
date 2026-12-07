import { createContext } from 'svelte';
import type { QuestionDeckSvelte } from '#lib/questions/answering/question-deck.svelte.ts';

/** The tab's question deck and the drafts behind it, set by the root layout so a page can answer from the same drafts as the stack and the sheet. */
export const [getQuestionDeck, setQuestionDeck] =
  createContext<QuestionDeckSvelte>();
