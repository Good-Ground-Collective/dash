import { API_BASE_URL } from '$app/env/public';
import {
  MissionControlTaskActions,
  type TaskActions,
} from '#lib/server/tasks/task-actions.ts';
import {
  MissionControlTaskThreadLoader,
  type TaskThreadLoader,
} from '#lib/server/tasks/task-thread-loader.ts';
import type { Actions, PageServerLoad } from './$types';

const threadLoader: TaskThreadLoader = new MissionControlTaskThreadLoader({
  apiBaseUrl: API_BASE_URL,
});

const taskActions: TaskActions = new MissionControlTaskActions({
  apiBaseUrl: API_BASE_URL,
});

export const load: PageServerLoad = threadLoader.load;

export const actions = {
  followUp: taskActions.followUp,
  markAnswered: taskActions.markAnswered,
  cancel: taskActions.cancel,
  interrupt: taskActions.interrupt,
  retry: taskActions.retry,
} satisfies Actions;
