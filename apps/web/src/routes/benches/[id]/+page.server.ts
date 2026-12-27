import { API_BASE_URL } from '$app/env/public';
import {
  type BenchHarnessUpdateAction,
  MissionControlBenchHarnessUpdateAction,
} from '#lib/server/benches/bench-harness-update-action.ts';
import {
  type BenchSettingsAction,
  MissionControlBenchSettingsAction,
} from '#lib/server/benches/bench-settings-action.ts';
import {
  type BenchesLoader,
  MissionControlBenchesLoader,
} from '#lib/server/benches/benches-loader.ts';
import type { Actions, PageServerLoad } from './$types';

const benchesLoader: BenchesLoader = new MissionControlBenchesLoader({
  apiBaseUrl: API_BASE_URL,
});

const benchSettingsAction: BenchSettingsAction =
  new MissionControlBenchSettingsAction({ apiBaseUrl: API_BASE_URL });

const benchHarnessUpdateAction: BenchHarnessUpdateAction =
  new MissionControlBenchHarnessUpdateAction({ apiBaseUrl: API_BASE_URL });

export const load: PageServerLoad = benchesLoader.bench;

export const actions = {
  change: benchSettingsAction.change,
  personal: benchSettingsAction.personal,
  update: benchHarnessUpdateAction.update,
} satisfies Actions;
