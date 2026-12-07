import { createContext } from 'svelte';
import type { QuestionSender } from '#lib/questions/answering/sending/question-sender.ts';

/** The tab's one question sender, set by the root layout so every place that answers a question sends the same way. */
export const [getQuestionSender, setQuestionSender] =
  createContext<QuestionSender>();
