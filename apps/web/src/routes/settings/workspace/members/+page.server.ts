import { API_BASE_URL } from '$app/env/public';
import {
  MissionControlWorkspaceMembersLoader,
  type WorkspaceMembersLoader,
} from '#lib/server/workspaces/workspace-members-loader.ts';
import type { PageServerLoad } from './$types';

const membersLoader: WorkspaceMembersLoader =
  new MissionControlWorkspaceMembersLoader({ apiBaseUrl: API_BASE_URL });

export const load: PageServerLoad = membersLoader.page;
