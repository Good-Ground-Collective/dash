import { redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpWorkspaceAdministration } from '#lib/api/workspaces/workspace-administration.ts';
import { myWorkspacesSchema } from '#lib/api/workspaces/workspace-contracts.ts';
import type { WorkspaceMember } from '#lib/api/workspaces/workspace-member-contracts.ts';
import {
  type AuthPageLoadEvent,
  shellDataSchema,
} from '#lib/server/auth-page-loader.ts';

export const workspaceMembersLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type WorkspaceMembersLoaderProps = z.input<
  typeof workspaceMembersLoaderPropsSchema
>;

export type WorkspaceMembersState =
  | { status: 'loaded'; members: WorkspaceMember[] }
  | { status: 'no-active-workspace' }
  | { status: 'unavailable' };

const shellWorkspacesSchema = shellDataSchema.extend({
  workspaces: myWorkspacesSchema.nullable(),
});

/** Reads the active workspace's members for Settings. A failed read never fails the page. */
export interface WorkspaceMembersLoader {
  /** `/settings/workspace/members`, for a signed-in person. */
  readonly page: (
    event: AuthPageLoadEvent,
  ) => Promise<{ workspaceMembers: WorkspaceMembersState }>;
}

export class MissionControlWorkspaceMembersLoader implements WorkspaceMembersLoader {
  private readonly apiBaseUrl: string;

  constructor(props: WorkspaceMembersLoaderProps) {
    this.apiBaseUrl = workspaceMembersLoaderPropsSchema.parse(props).apiBaseUrl;
  }

  readonly page = async (
    event: AuthPageLoadEvent,
  ): Promise<{ workspaceMembers: WorkspaceMembersState }> => {
    const shell = shellWorkspacesSchema.parse(await event.parent());
    if (shell.viewer === null) redirect(303, '/sign-in');
    if (shell.workspaces === null) {
      return { workspaceMembers: { status: 'unavailable' } };
    }

    const workspaceId = shell.workspaces.activeWorkspaceId;
    if (workspaceId === null) {
      return { workspaceMembers: { status: 'no-active-workspace' } };
    }
    return { workspaceMembers: await this.read({ event, workspaceId }) };
  };

  private async read(props: {
    event: AuthPageLoadEvent;
    workspaceId: string;
  }): Promise<WorkspaceMembersState> {
    const administration = new HttpWorkspaceAdministration({
      baseUrl: this.apiBaseUrl,
      fetch: props.event.fetch,
    });
    try {
      return {
        status: 'loaded',
        members: await administration.members(props),
      };
    } catch (error) {
      if (error instanceof MissionControlError && error.status === 401) {
        redirect(303, '/sign-in');
      }
      console.warn(`Mission Control did not list members: ${String(error)}`);
      return { status: 'unavailable' };
    }
  }
}
