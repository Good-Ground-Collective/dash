import { redirect, type ServerLoadEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import type { MyWorkspaces } from '#lib/api/workspaces/workspace-contracts.ts';
import { HttpWorkspaces } from '#lib/api/workspaces/workspaces.ts';
import { workspaceQuery } from '#lib/workspaces/workspace-query.ts';

export const linkedWorkspacePropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type LinkedWorkspaceProps = z.input<typeof linkedWorkspacePropsSchema>;

export type LinkedWorkspaceLoadEvent = Pick<
  ServerLoadEvent,
  'fetch' | 'isDataRequest'
> & {
  url: Pick<URL, 'pathname' | 'search' | 'searchParams'>;
  request: Pick<Request, 'method' | 'headers'>;
};

/** The workspace a page's link names, such as the link a push carries. */
export interface LinkedWorkspace {
  /**
   * Switches the session to the workspace the address names, when it is one of the person's
   * and not the one they act in, then redirects to the address without it. The redirect happens
   * whatever the name turns out to be, so another person's workspace, an unknown one and a
   * failed switch all look the same. Only a document being opened does any of this: a client
   * navigation, a hover preload, a prefetch, a form post, a frame or a request for an image or
   * data never switches. A link followed from another site or app does.
   */
  readonly open: (props: {
    event: LinkedWorkspaceLoadEvent;
    /** `null` when signed out or unknown, which leaves the address as it is. */
    workspaces: MyWorkspaces | null;
  }) => Promise<void>;
}

export class MissionControlLinkedWorkspace implements LinkedWorkspace {
  private readonly apiBaseUrl: string;

  constructor(props: LinkedWorkspaceProps) {
    this.apiBaseUrl = linkedWorkspacePropsSchema.parse(props).apiBaseUrl;
  }

  readonly open = async (props: {
    event: LinkedWorkspaceLoadEvent;
    workspaces: MyWorkspaces | null;
  }): Promise<void> => {
    const { event, workspaces } = props;
    if (!this.isDocumentBeingOpened(event)) return;

    const requested = workspaceQuery.requestedBy(event.url);
    if (requested === null || workspaces === null) return;

    const joined = workspaces.workspaces.some(({ id }) => id === requested);
    if (joined && requested !== workspaces.activeWorkspaceId) {
      await this.switchTo({ event, workspaceId: requested });
    }

    redirect(303, workspaceQuery.pathWithout(event.url));
  };

  private isDocumentBeingOpened(event: LinkedWorkspaceLoadEvent): boolean {
    if (event.isDataRequest || event.request.method !== 'GET') return false;

    const { headers } = event.request;
    const mode = headers.get('sec-fetch-mode') ?? 'navigate';
    const destination = headers.get('sec-fetch-dest') ?? 'document';
    if (mode !== 'navigate' || destination !== 'document') return false;

    return !headers.get('sec-purpose')?.includes('prefetch');
  }

  private async switchTo(props: {
    event: LinkedWorkspaceLoadEvent;
    workspaceId: string;
  }): Promise<void> {
    const workspaces = new HttpWorkspaces({
      baseUrl: this.apiBaseUrl,
      fetch: props.event.fetch,
    });
    try {
      await workspaces.switchTo(props.workspaceId);
    } catch (error) {
      console.warn(
        `Mission Control did not switch to the linked workspace: ${String(error)}`,
      );
    }
  }
}
