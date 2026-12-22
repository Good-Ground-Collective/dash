import type { RequestEvent } from '@sveltejs/kit';

export type TaskActionEvent = Pick<
  RequestEvent,
  'fetch' | 'params' | 'request'
>;
