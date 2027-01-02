import { API_BASE_URL } from '$app/env/public';
import {
  MissionControlObjectiveDetailLoader,
  type ObjectiveDetailLoader,
} from '#lib/server/objectives/objective-detail-loader.ts';
import {
  type MissionRunActions,
  MissionControlMissionRunActions,
} from '#lib/server/objectives/mission-run-actions.ts';
import {
  type MissionPrepareAction,
  MissionControlMissionPrepareAction,
} from '#lib/server/objectives/mission-start/mission-prepare-action.ts';
import {
  type MissionStartAction,
  MissionControlMissionStartAction,
} from '#lib/server/objectives/mission-start/mission-start-action.ts';
import {
  MissionControlObjectiveNoteActions,
  type ObjectiveNoteActions,
} from '#lib/server/objectives/objective-note-actions.ts';
import {
  MissionControlObjectiveResearchAction,
  type ObjectiveResearchAction,
} from '#lib/server/objectives/objective-research-action.ts';
import {
  MissionControlObjectiveSyncAction,
  type ObjectiveSyncAction,
} from '#lib/server/objectives/objective-sync-action.ts';
import type { Actions, PageServerLoad } from './$types';

const detailLoader: ObjectiveDetailLoader =
  new MissionControlObjectiveDetailLoader({ apiBaseUrl: API_BASE_URL });

const missionRunActions: MissionRunActions =
  new MissionControlMissionRunActions({ apiBaseUrl: API_BASE_URL });

const missionStartAction: MissionStartAction =
  new MissionControlMissionStartAction({ apiBaseUrl: API_BASE_URL });

const missionPrepareAction: MissionPrepareAction =
  new MissionControlMissionPrepareAction({ apiBaseUrl: API_BASE_URL });

const noteActions: ObjectiveNoteActions =
  new MissionControlObjectiveNoteActions({ apiBaseUrl: API_BASE_URL });

const researchAction: ObjectiveResearchAction =
  new MissionControlObjectiveResearchAction({ apiBaseUrl: API_BASE_URL });

const syncAction: ObjectiveSyncAction = new MissionControlObjectiveSyncAction({
  apiBaseUrl: API_BASE_URL,
});

export const load: PageServerLoad = detailLoader.load;

export const actions = {
  syncNow: syncAction.syncNow,
  pauseMission: missionRunActions.pauseMission,
  resumeMission: missionRunActions.resumeMission,
  stopMission: missionRunActions.stopMission,
  startMission: missionStartAction.startMission,
  prepareMission: missionPrepareAction.prepareMission,
  research: researchAction.research,
  editNote: noteActions.editNote,
  deleteNote: noteActions.deleteNote,
  markNotesSeen: noteActions.markNotesSeen,
} satisfies Actions;
