import { API_BASE_URL } from '$app/env/public';
import {
  MissionControlTaskActions,
  type TaskActions,
} from '#lib/server/tasks/task-actions.ts';
import {
  MissionControlTasksLoader,
  type TasksLoader,
} from '#lib/server/tasks/tasks-loader.ts';
import type { Actions, PageServerLoad } from './$types';

const tasksLoader: TasksLoader = new MissionControlTasksLoader({
  apiBaseUrl: API_BASE_URL,
});

const taskActions: TaskActions = new MissionControlTaskActions({
  apiBaseUrl: API_BASE_URL,
});

export const load: PageServerLoad = tasksLoader.load;

export const actions = { ask: taskActions.ask } satisfies Actions;
