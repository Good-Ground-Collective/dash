import { API_BASE_URL } from '$app/env/public';
import {
  MissionControlTaskTranscriptLoader,
  type TaskTranscriptLoader,
} from '#lib/server/tasks/task-transcript-loader.ts';
import type { LayoutServerLoad } from './$types';

const transcriptLoader: TaskTranscriptLoader =
  new MissionControlTaskTranscriptLoader({ apiBaseUrl: API_BASE_URL });

export const load: LayoutServerLoad = transcriptLoader.load;
