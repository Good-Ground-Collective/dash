import { API_BASE_URL } from '$app/env/public';
import {
  type MappingPageLoader,
  MissionControlMappingPageLoader,
} from '#lib/server/tracker-mappings/mapping-page-loader.ts';
import type { PageServerLoad } from './$types';

const loader: MappingPageLoader = new MissionControlMappingPageLoader({
  apiBaseUrl: API_BASE_URL,
});

export const load: PageServerLoad = loader.github;
