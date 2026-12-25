import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';
import {
  type CreatedInvite,
  createdInviteSchema,
  type InvitePreview,
  invitePreviewSchema,
  type JoinedWorkspace,
  joinedWorkspaceSchema,
  type OpenInvite,
  openInvitesSchema,
  type WorkspaceRole,
} from '#lib/api/workspaces/workspace-invite-contracts.ts';

export const httpWorkspaceInvitesPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
});

export type HttpWorkspaceInvitesProps = z.input<
  typeof httpWorkspaceInvitesPropsSchema
>;

/** The invite links of the active workspace, and what the holder of one can do with it. */
export interface WorkspaceInvites {
  create(props: { role: WorkspaceRole }): Promise<CreatedInvite>;
  list(): Promise<OpenInvite[]>;
  revoke(props: { id: string }): Promise<void>;
  /** What a link offers. Needs no session. */
  preview(props: { token: string }): Promise<InvitePreview>;
  /** Spends a link for the signed-in person. */
  join(props: { token: string }): Promise<JoinedWorkspace>;
}

/** Calls Mission Control's `/api/workspaces/invites` with credentials. Failures are `MissionControlError`s. A token only ever travels in a request body. */
export class HttpWorkspaceInvites implements WorkspaceInvites {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;

  constructor(props: HttpWorkspaceInvitesProps) {
    const valid = httpWorkspaceInvitesPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
  }

  async create(props: { role: WorkspaceRole }): Promise<CreatedInvite> {
    return this.post({
      path: 'api/workspaces/invites',
      body: { role: props.role },
      schema: createdInviteSchema,
    });
  }

  async list(): Promise<OpenInvite[]> {
    const path = 'api/workspaces/invites';
    const response = await this.fetcher(this.endpoint.url(path), {
      credentials: 'include',
      headers: { accept: 'application/json' },
    });

    const { invites } = await this.endpoint.read({
      path,
      response,
      schema: openInvitesSchema,
    });
    return invites;
  }

  async revoke(props: { id: string }): Promise<void> {
    const path = `api/workspaces/invites/${encodeURIComponent(props.id)}`;
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'DELETE',
      credentials: 'include',
      headers: { accept: 'application/json' },
    });

    await this.endpoint.readNoContent({ path, response });
  }

  async preview(props: { token: string }): Promise<InvitePreview> {
    return this.post({
      path: 'api/workspaces/invites/preview',
      body: { token: props.token },
      schema: invitePreviewSchema,
    });
  }

  async join(props: { token: string }): Promise<JoinedWorkspace> {
    return this.post({
      path: 'api/workspaces/invites/join',
      body: { token: props.token },
      schema: joinedWorkspaceSchema,
    });
  }

  private async post<T>(props: {
    path: string;
    body: object;
    schema: z.ZodType<T>;
  }): Promise<T> {
    const response = await this.fetcher(this.endpoint.url(props.path), {
      method: 'POST',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify(props.body),
    });

    return this.endpoint.read({
      path: props.path,
      response,
      schema: props.schema,
    });
  }

  /** For the page: global `fetch`, which sends the person's Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpWorkspaceInvites {
    return new HttpWorkspaceInvites({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
