import { MovedSections } from '#lib/settings/moved-sections.ts';
import type { RequestHandler } from './$types';

const get: RequestHandler = MovedSections.handler('/settings/status-mapping');

export { get as GET };
