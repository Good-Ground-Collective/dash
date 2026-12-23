import { API_BASE_URL } from '$app/env/public';
import {
  type AgentProfilesAction,
  MissionControlAgentProfilesAction,
} from '#lib/server/agents/agent-profiles-action.ts';
import {
  type AgentProfilesLoader,
  MissionControlAgentProfilesLoader,
} from '#lib/server/agents/agent-profiles-loader.ts';
import type { Actions, PageServerLoad } from './$types';

const agentProfilesLoader: AgentProfilesLoader =
  new MissionControlAgentProfilesLoader({ apiBaseUrl: API_BASE_URL });

const agentProfilesAction: AgentProfilesAction =
  new MissionControlAgentProfilesAction({ apiBaseUrl: API_BASE_URL });

export const load: PageServerLoad = agentProfilesLoader.list;

export const actions = {
  create: agentProfilesAction.create,
} satisfies Actions;
