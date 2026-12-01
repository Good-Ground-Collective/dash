import { API_BASE_URL } from '$app/env/public';
import {
  MissionControlObjectivesPageLoader,
  type ObjectivesPageLoader,
} from '#lib/server/objectives/objectives-page-loader.ts';
import {
  MissionControlRememberedObjectivesFilter,
  type RememberedObjectivesFilter,
} from '#lib/server/objectives/remembered-objectives-filter.ts';
import {
  MissionControlObjectiveOverlayAction,
  type ObjectiveOverlayAction,
} from '#lib/server/objective-overlay-action.ts';
import {
  MissionControlOrphanResolutionAction,
  type OrphanResolutionAction,
} from '#lib/server/orphans/orphan-resolution-action.ts';
import type { Actions, PageServerLoad } from './$types';

const pageLoader: ObjectivesPageLoader = new MissionControlObjectivesPageLoader(
  { apiBaseUrl: API_BASE_URL },
);

const overlayAction: ObjectiveOverlayAction =
  new MissionControlObjectiveOverlayAction({ apiBaseUrl: API_BASE_URL });

const orphanAction: OrphanResolutionAction =
  new MissionControlOrphanResolutionAction({ apiBaseUrl: API_BASE_URL });

const rememberedFilter: RememberedObjectivesFilter =
  new MissionControlRememberedObjectivesFilter({ apiBaseUrl: API_BASE_URL });

export const load: PageServerLoad = pageLoader.load;

export const actions = {
  overlay: overlayAction.edit,
  orphan: orphanAction.resolve,
  filter: rememberedFilter.save,
} satisfies Actions;
