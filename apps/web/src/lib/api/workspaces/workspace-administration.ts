import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';
import {
  type JoinedWorkspace,
  joinedWorkspaceSchema,
  type WorkspaceRole,
} from '#lib/api/workspaces/workspace-invite-contracts.ts';
import {
  renamedWorkspaceSchema,
  type WorkspaceMember,
  workspaceMemberSchema,
  workspaceMembersSchema,
} from '#lib/api/workspaces/workspace-member-contracts.ts';

export const httpWorkspaceAdministrationPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
});

export type HttpWorkspaceAdministrationProps = z.input<
  typeof httpWorkspaceAdministrationPropsSchema
>;

/** Making, renaming and deleting workspaces, and who is in them. */
export interface WorkspaceAdministration {
  /** `switched` is false when the workspace exists but the session still acts where it did. */
  create(props: { name: string }): Promise<JoinedWorkspace>;
  rename(props: { workspaceId: string; name: string }): Promise<void>;
  /** Needs a recent sign-in, else rejects with `SESSION_NOT_FRESH`. */
  delete(props: { workspaceId: string }): Promise<void>;
  /** In the order they joined. */
  members(props: { workspaceId: string }): Promise<WorkspaceMember[]>;
  changeRole(props: {
    workspaceId: string;
    userId: string;
    role: WorkspaceRole;
  }): Promise<void>;
  removeMember(props: { workspaceId: string; userId: string }): Promise<void>;
  leave(props: { workspaceId: string }): Promise<void>;
}

/** Calls Mission Control's `/api/workspaces` with credentials. Failures are `MissionControlError`s. */
export class HttpWorkspaceAdministration implements WorkspaceAdministration {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;

  constructor(props: HttpWorkspaceAdministrationProps) {
    const valid = httpWorkspaceAdministrationPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
  }

  async create(props: { name: string }): Promise<JoinedWorkspace> {
    const path = 'api/workspaces';
    const response = await this.send({
      path,
      method: 'POST',
      body: { name: props.name },
    });

    return this.endpoint.read({
      path,
      response,
      schema: joinedWorkspaceSchema,
    });
  }

  async rename(props: { workspaceId: string; name: string }): Promise<void> {
    const path = this.path(props.workspaceId);
    const response = await this.send({
      path,
      method: 'PATCH',
      body: { name: props.name },
    });

    await this.endpoint.read({
      path,
      response,
      schema: renamedWorkspaceSchema,
    });
  }

  async delete(props: { workspaceId: string }): Promise<void> {
    await this.sendExpectingNoContent({
      path: this.path(props.workspaceId),
      method: 'DELETE',
    });
  }

  async members(props: { workspaceId: string }): Promise<WorkspaceMember[]> {
    const path = `${this.path(props.workspaceId)}/members`;
    const response = await this.send({ path, method: 'GET' });
    const { members } = await this.endpoint.read({
      path,
      response,
      schema: workspaceMembersSchema,
    });

    return members;
  }

  async changeRole(props: {
    workspaceId: string;
    userId: string;
    role: WorkspaceRole;
  }): Promise<void> {
    const path = this.memberPath(props);
    const response = await this.send({
      path,
      method: 'PATCH',
      body: { role: props.role },
    });

    await this.endpoint.read({
      path,
      response,
      schema: workspaceMemberSchema,
    });
  }

  async removeMember(props: {
    workspaceId: string;
    userId: string;
  }): Promise<void> {
    await this.sendExpectingNoContent({
      path: this.memberPath(props),
      method: 'DELETE',
    });
  }

  async leave(props: { workspaceId: string }): Promise<void> {
    await this.sendExpectingNoContent({
      path: `${this.path(props.workspaceId)}/leave`,
      method: 'POST',
    });
  }

  private path(workspaceId: string): string {
    return `api/workspaces/${encodeURIComponent(workspaceId)}`;
  }

  private memberPath(props: { workspaceId: string; userId: string }): string {
    return `${this.path(props.workspaceId)}/members/${encodeURIComponent(props.userId)}`;
  }

  private send(props: {
    path: string;
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: object;
  }): Promise<Response> {
    const headers = new Headers({ accept: 'application/json' });
    const init: RequestInit = {
      method: props.method,
      credentials: 'include',
      headers,
    };
    if (props.body !== undefined) {
      headers.set('content-type', 'application/json');
      init.body = JSON.stringify(props.body);
    }
    return this.fetcher(this.endpoint.url(props.path), init);
  }

  private async sendExpectingNoContent(props: {
    path: string;
    method: 'POST' | 'DELETE';
  }): Promise<void> {
    const response = await this.send(props);
    await this.endpoint.readNoContent({ path: props.path, response });
  }

  /** For the page: global `fetch`, which sends the person's Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpWorkspaceAdministration {
    return new HttpWorkspaceAdministration({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
