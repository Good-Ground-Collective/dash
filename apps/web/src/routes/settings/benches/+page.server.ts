import { API_BASE_URL } from '$app/env/public';
import {
  type BenchSettingsAction,
  MissionControlBenchSettingsAction,
} from '#lib/server/benches/bench-settings-action.ts';
import {
  MissionControlSettingsLoader,
  type SettingsLoader,
} from '#lib/server/settings-loader.ts';
import type { Actions, PageServerLoad } from './$types';

const settingsLoader: SettingsLoader = new MissionControlSettingsLoader({
  apiBaseUrl: API_BASE_URL,
});

const benchSettingsAction: BenchSettingsAction =
  new MissionControlBenchSettingsAction({ apiBaseUrl: API_BASE_URL });

export const load: PageServerLoad = settingsLoader.benches;

export const actions = {
  change: benchSettingsAction.change,
  personal: benchSettingsAction.personal,
} satisfies Actions;
