import { MovedSections } from '#lib/settings/moved-sections.ts';
import type { RequestHandler } from './$types';

const get: RequestHandler =
  MovedSections.handlerKeepingQuery('/settings/github');

export { get as GET };
