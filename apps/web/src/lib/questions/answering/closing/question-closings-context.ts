import { createContext } from 'svelte';
import type { QuestionClosings } from '#lib/questions/answering/closing/question-closings.ts';

/** The tab's closed questions, set by the root layout for the question stack. */
export const [getQuestionClosings, setQuestionClosings] =
  createContext<QuestionClosings>();
