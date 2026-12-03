import { API_BASE_URL } from '$app/env/public';
import {
  type PullViewLoader,
  MissionControlPullViewLoader,
} from '#lib/server/pull-view/pull-view-loader.ts';
import type { PageServerLoad } from './$types';

const pullViewLoader: PullViewLoader = new MissionControlPullViewLoader({
  apiBaseUrl: API_BASE_URL,
});

export const load: PageServerLoad = pullViewLoader.pull;
