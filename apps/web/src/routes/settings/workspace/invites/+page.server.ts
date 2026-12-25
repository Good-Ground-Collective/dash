import { API_BASE_URL } from '$app/env/public';
import {
  MissionControlWorkspaceInvitesLoader,
  type WorkspaceInvitesLoader,
} from '#lib/server/workspaces/workspace-invites-loader.ts';
import type { PageServerLoad } from './$types';

const invitesLoader: WorkspaceInvitesLoader =
  new MissionControlWorkspaceInvitesLoader({ apiBaseUrl: API_BASE_URL });

export const load: PageServerLoad = invitesLoader.page;
