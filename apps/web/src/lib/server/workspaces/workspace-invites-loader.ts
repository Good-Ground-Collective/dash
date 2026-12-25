import { redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type { OpenInvite } from '#lib/api/workspaces/workspace-invite-contracts.ts';
import { HttpWorkspaceInvites } from '#lib/api/workspaces/workspace-invites.ts';
import {
  type AuthPageLoadEvent,
  shellDataSchema,
} from '#lib/server/auth-page-loader.ts';

export const workspaceInvitesLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type WorkspaceInvitesLoaderProps = z.input<
  typeof workspaceInvitesLoaderPropsSchema
>;

export type WorkspaceInvitesState =
  | { status: 'loaded'; invites: OpenInvite[] }
  | { status: 'not-allowed' }
  | { status: 'no-active-workspace' }
  | { status: 'unavailable' };

/** Reads the active workspace's open invites for Settings. A failed read never fails the page. */
export interface WorkspaceInvitesLoader {
  /** `/settings/workspace/invites`, for a signed-in person. */
  readonly page: (
    event: AuthPageLoadEvent,
  ) => Promise<{ workspaceInvites: WorkspaceInvitesState }>;
}

export class MissionControlWorkspaceInvitesLoader implements WorkspaceInvitesLoader {
  private readonly apiBaseUrl: string;

  constructor(props: WorkspaceInvitesLoaderProps) {
    this.apiBaseUrl = workspaceInvitesLoaderPropsSchema.parse(props).apiBaseUrl;
  }

  readonly page = async (
    event: AuthPageLoadEvent,
  ): Promise<{ workspaceInvites: WorkspaceInvitesState }> => {
    const shell = shellDataSchema.parse(await event.parent());
    if (shell.viewer === null) redirect(303, '/sign-in');
    return { workspaceInvites: await this.read(event) };
  };

  private async read(event: AuthPageLoadEvent): Promise<WorkspaceInvitesState> {
    const invites = new HttpWorkspaceInvites({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
    try {
      return { status: 'loaded', invites: await invites.list() };
    } catch (error) {
      const failure = error instanceof MissionControlError ? error : null;
      if (failure?.status === 401) redirect(303, '/sign-in');
      if (failure?.code === 'WORKSPACE_PERMISSION_DENIED') {
        return { status: 'not-allowed' };
      }
      if (failure?.code === 'NO_ACTIVE_WORKSPACE') {
        return { status: 'no-active-workspace' };
      }
      console.warn(`Mission Control did not list invites: ${String(error)}`);
      return { status: 'unavailable' };
    }
  }
}
