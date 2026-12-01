import { API_BASE_URL } from '$app/env/public';
import {
  type BenchHarnessUpdateAction,
  MissionControlBenchHarnessUpdateAction,
} from '#lib/server/benches/bench-harness-update-action.ts';
import {
  type BenchesLoader,
  MissionControlBenchesLoader,
} from '#lib/server/benches/benches-loader.ts';
import type { Actions, PageServerLoad } from './$types';

const benchesLoader: BenchesLoader = new MissionControlBenchesLoader({
  apiBaseUrl: API_BASE_URL,
});

const benchHarnessUpdateAction: BenchHarnessUpdateAction =
  new MissionControlBenchHarnessUpdateAction({ apiBaseUrl: API_BASE_URL });

export const load: PageServerLoad = benchesLoader.page;

export const actions = {
  update: benchHarnessUpdateAction.update,
} satisfies Actions;
