import { APPLE_APP_IDS } from '$app/env/private';
import { EnvironmentAppSiteAssociation } from '#lib/server/app-site-association/app-site-association.ts';
import type { RequestHandler } from './$types';

const get: RequestHandler =
  EnvironmentAppSiteAssociation.from(APPLE_APP_IDS).respond;

export { get as GET };
