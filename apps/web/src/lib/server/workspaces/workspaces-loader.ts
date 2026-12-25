import type { ServerLoadEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type { MyWorkspaces } from '#lib/api/workspaces/workspace-contracts.ts';
import { HttpWorkspaces } from '#lib/api/workspaces/workspaces.ts';

export const workspacesLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type WorkspacesLoaderProps = z.input<typeof workspacesLoaderPropsSchema>;

export type WorkspacesLoadEvent = Pick<ServerLoadEvent, 'fetch'>;

/** Reads the viewer's workspaces for the shell. A failed read never fails the page. */
export interface WorkspacesLoader {
  /** `null` when Mission Control couldn't say. */
  readonly read: (event: WorkspacesLoadEvent) => Promise<MyWorkspaces | null>;
}

export class MissionControlWorkspacesLoader implements WorkspacesLoader {
  private readonly apiBaseUrl: string;

  constructor(props: WorkspacesLoaderProps) {
    this.apiBaseUrl = workspacesLoaderPropsSchema.parse(props).apiBaseUrl;
  }

  readonly read = async (
    event: WorkspacesLoadEvent,
  ): Promise<MyWorkspaces | null> => {
    const workspaces = new HttpWorkspaces({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });

    try {
      return await workspaces.mine();
    } catch (error) {
      if (error instanceof MissionControlError && error.status === 401) {
        return null;
      }
      console.warn(
        `Mission Control did not list the viewer’s workspaces: ${String(error)}`,
      );
      return null;
    }
  };
}
