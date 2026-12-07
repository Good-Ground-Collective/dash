import { API_BASE_URL } from '$app/env/public';
import {
  MissionControlQuestionLoader,
  type QuestionLoader,
} from '#lib/server/questions/question-loader.ts';
import type { PageServerLoad } from './$types';

const questionLoader: QuestionLoader = new MissionControlQuestionLoader({
  apiBaseUrl: API_BASE_URL,
});

export const load: PageServerLoad = questionLoader.load;
