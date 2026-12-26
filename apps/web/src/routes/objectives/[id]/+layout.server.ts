import { API_BASE_URL } from '$app/env/public';
import {
  type MissionChatLoader,
  MissionControlMissionChatLoader,
} from '#lib/server/objectives/mission-chat/mission-chat-loader.ts';
import type { LayoutServerLoad } from './$types';

const missionChatLoader: MissionChatLoader =
  new MissionControlMissionChatLoader({ apiBaseUrl: API_BASE_URL });

export const load: LayoutServerLoad = missionChatLoader.transcript;
