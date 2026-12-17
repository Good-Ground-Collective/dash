import { API_BASE_URL } from '$app/env/public';
import {
  type ArtifactPageLoader,
  MissionControlArtifactPageLoader,
} from '#lib/server/artifacts/artifact-page-loader.ts';
import type { PageServerLoad } from './$types';

const pageLoader: ArtifactPageLoader = new MissionControlArtifactPageLoader({
  apiBaseUrl: API_BASE_URL,
});

export const load: PageServerLoad = pageLoader.load;
