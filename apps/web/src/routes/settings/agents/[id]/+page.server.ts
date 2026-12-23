import { API_BASE_URL } from '$app/env/public';
import {
  type AgentIdentityAction,
  MissionControlAgentIdentityAction,
} from '#lib/server/agents/agent-identity-action.ts';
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

const agentIdentityAction: AgentIdentityAction =
  new MissionControlAgentIdentityAction({ apiBaseUrl: API_BASE_URL });

export const load: PageServerLoad = agentProfilesLoader.profile;

export const actions = {
  save: agentProfilesAction.save,
  persona: agentProfilesAction.persona,
  plugin: agentProfilesAction.plugin,
  lendToken: agentProfilesAction.lendToken,
  pinToken: agentProfilesAction.pinToken,
  bench: agentProfilesAction.bench,
  defaultBench: agentProfilesAction.defaultBench,
  archive: agentProfilesAction.archive,
  connectGithubApp: agentIdentityAction.connectGithubApp,
  disconnectGithubApp: agentIdentityAction.disconnectGithubApp,
} satisfies Actions;
