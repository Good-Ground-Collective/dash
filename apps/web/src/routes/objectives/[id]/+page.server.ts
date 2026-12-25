import { API_BASE_URL } from '$app/env/public';
import {
  MissionControlObjectiveDetailLoader,
  type ObjectiveDetailLoader,
} from '#lib/server/objectives/objective-detail-loader.ts';
import {
  type MissionStopAction,
  MissionControlMissionStopAction,
} from '#lib/server/objectives/mission-stop-action.ts';
import {
  type MissionStartAction,
  MissionControlMissionStartAction,
} from '#lib/server/objectives/mission-start-action.ts';
import {
  MissionControlObjectiveNoteActions,
  type ObjectiveNoteActions,
} from '#lib/server/objectives/objective-note-actions.ts';
import {
  MissionControlObjectiveResearchAction,
  type ObjectiveResearchAction,
} from '#lib/server/objectives/objective-research-action.ts';
import type { Actions, PageServerLoad } from './$types';

const detailLoader: ObjectiveDetailLoader =
  new MissionControlObjectiveDetailLoader({ apiBaseUrl: API_BASE_URL });

const missionStopAction: MissionStopAction =
  new MissionControlMissionStopAction({ apiBaseUrl: API_BASE_URL });

const missionStartAction: MissionStartAction =
  new MissionControlMissionStartAction({ apiBaseUrl: API_BASE_URL });

const noteActions: ObjectiveNoteActions =
  new MissionControlObjectiveNoteActions({ apiBaseUrl: API_BASE_URL });

const researchAction: ObjectiveResearchAction =
  new MissionControlObjectiveResearchAction({ apiBaseUrl: API_BASE_URL });

export const load: PageServerLoad = detailLoader.load;

export const actions = {
  stopMission: missionStopAction.stopMission,
  startMission: missionStartAction.startMission,
  research: researchAction.research,
  editNote: noteActions.editNote,
  deleteNote: noteActions.deleteNote,
  markNotesSeen: noteActions.markNotesSeen,
} satisfies Actions;
