import { API_BASE_URL } from '$app/env/public';
import {
  MissionControlObjectiveDetailLoader,
  type ObjectiveDetailLoader,
} from '#lib/server/objectives/objective-detail-loader.ts';
import type { PageServerLoad } from './$types';

const detailLoader: ObjectiveDetailLoader =
  new MissionControlObjectiveDetailLoader({ apiBaseUrl: API_BASE_URL });

export const load: PageServerLoad = detailLoader.load;
