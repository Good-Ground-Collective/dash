import { API_BASE_URL } from '$app/env/public';
import {
  MissionControlSettingsLoader,
  type SettingsLoader,
} from '#lib/server/settings-loader.ts';
import {
  MissionControlTaskSettingsAction,
  type TaskSettingsAction,
} from '#lib/server/tasks/task-settings-action.ts';
import type { Actions, PageServerLoad } from './$types';

const settingsLoader: SettingsLoader = new MissionControlSettingsLoader({
  apiBaseUrl: API_BASE_URL,
});

const taskSettingsAction: TaskSettingsAction =
  new MissionControlTaskSettingsAction({ apiBaseUrl: API_BASE_URL });

export const load: PageServerLoad = settingsLoader.tasks;

export const actions = { save: taskSettingsAction.save } satisfies Actions;
