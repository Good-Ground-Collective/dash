import { API_BASE_URL } from '$app/env/public';
import {
  type BenchesLoader,
  MissionControlBenchesLoader,
} from '#lib/server/benches/benches-loader.ts';
import type { PageServerLoad } from './$types';

const benchesLoader: BenchesLoader = new MissionControlBenchesLoader({
  apiBaseUrl: API_BASE_URL,
});

export const load: PageServerLoad = benchesLoader.page;
