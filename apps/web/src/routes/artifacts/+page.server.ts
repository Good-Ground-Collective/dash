import { API_BASE_URL } from '$app/env/public';
import {
  type ArtifactListLoader,
  MissionControlArtifactListLoader,
} from '#lib/server/artifacts/artifact-list-loader.ts';
import type { PageServerLoad } from './$types';

const listLoader: ArtifactListLoader = new MissionControlArtifactListLoader({
  apiBaseUrl: API_BASE_URL,
});

export const load: PageServerLoad = listLoader.load;
