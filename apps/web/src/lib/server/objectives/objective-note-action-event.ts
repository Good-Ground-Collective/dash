import type { RequestEvent } from '@sveltejs/kit';

export type ObjectiveNoteActionEvent = Pick<
  RequestEvent,
  'fetch' | 'params' | 'request'
>;
