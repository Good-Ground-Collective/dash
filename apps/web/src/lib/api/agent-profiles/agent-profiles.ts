import { z } from 'zod';
import {
  type AgentGithubAppConnection,
  type AgentProfile,
  type AgentProfileBenchAssignment,
  type AgentProfileChanges,
  agentProfileListSchema,
  agentProfileSchema,
  type GithubAppRejection,
  githubAppRejectionSchema,
} from '#lib/api/agent-profiles/agent-profile-contracts.ts';
import { GithubAppRejectedError } from '#lib/api/agent-profiles/github-app-rejected-error.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import {
  jsonTextSchema,
  MissionControlEndpoint,
} from '#lib/api/mission-control-endpoint.ts';

const path = 'api/agent-profiles';

export const httpAgentProfilesPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(5000)
    .describe(
      'Agent profiles are stored by Mission Control, so they never wait long.',
    ),
  verificationTimeoutMs: z
    .number()
    .int()
    .positive()
    .default(30_000)
    .describe(
      'Connecting a GitHub App waits while Mission Control asks GitHub about it.',
    ),
});

export type HttpAgentProfilesProps = z.input<
  typeof httpAgentProfilesPropsSchema
>;

/**
 * The agent profiles of the signed-in person's active workspace. Failures are
 * `MissionControlError`s: `SIGN_IN_REQUIRED` when signed out, `NO_ACTIVE_WORKSPACE` (409),
 * `AGENT_PROFILE_NOT_FOUND` (404) for a profile that isn't the workspace's,
 * `AGENT_PROFILE_NAME_TAKEN` (409) and `BENCH_NOT_FOUND` for a bench that isn't its own. The GitHub
 * App changes also fail with `WORKSPACE_PERMISSION_DENIED` (403), `AGENT_IDENTITY_UNAVAILABLE`
 * (503) and `GITHUB_UNREACHABLE` (502).
 */
export interface AgentProfilesClient {
  /** Archived profiles come along with the others. */
  list(): Promise<AgentProfile[]>;
  get(props: { id: string }): Promise<AgentProfile>;
  create(props: { name: string }): Promise<AgentProfile>;
  change(props: {
    id: string;
    changes: AgentProfileChanges;
  }): Promise<AgentProfile>;
  assignBenches(props: {
    id: string;
    assignment: AgentProfileBenchAssignment;
  }): Promise<AgentProfile>;
  setArchived(props: { id: string; archived: boolean }): Promise<AgentProfile>;
  /** Connects or replaces the agent’s App. Throws `GithubAppRejectedError` for an unfit one. */
  connectGithubApp(props: {
    id: string;
    app: AgentGithubAppConnection;
  }): Promise<AgentProfile>;
  disconnectGithubApp(props: { id: string }): Promise<AgentProfile>;
}

/** Calls Mission Control's `/api/agent-profiles` routes with credentials, from the web server. */
export class HttpAgentProfiles implements AgentProfilesClient {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;
  private readonly verificationTimeoutMs: number;

  constructor(props: HttpAgentProfilesProps) {
    const valid = httpAgentProfilesPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
    this.verificationTimeoutMs = valid.verificationTimeoutMs;
  }

  async list(): Promise<AgentProfile[]> {
    const list = await this.send({
      method: 'GET',
      path: `${path}?archived=true`,
      schema: agentProfileListSchema,
    });
    return list.profiles;
  }

  get(props: { id: string }): Promise<AgentProfile> {
    return this.send({
      method: 'GET',
      path: this.profilePath(props.id),
      schema: agentProfileSchema,
    });
  }

  create(props: { name: string }): Promise<AgentProfile> {
    return this.send({
      method: 'POST',
      path,
      body: { name: props.name },
      schema: agentProfileSchema,
    });
  }

  change(props: {
    id: string;
    changes: AgentProfileChanges;
  }): Promise<AgentProfile> {
    return this.send({
      method: 'PATCH',
      path: this.profilePath(props.id),
      body: props.changes,
      schema: agentProfileSchema,
    });
  }

  assignBenches(props: {
    id: string;
    assignment: AgentProfileBenchAssignment;
  }): Promise<AgentProfile> {
    return this.send({
      method: 'PUT',
      path: `${this.profilePath(props.id)}/benches`,
      body: props.assignment,
      schema: agentProfileSchema,
    });
  }

  setArchived(props: { id: string; archived: boolean }): Promise<AgentProfile> {
    const action = props.archived ? 'archive' : 'unarchive';
    return this.send({
      method: 'POST',
      path: `${this.profilePath(props.id)}/${action}`,
      schema: agentProfileSchema,
    });
  }

  async connectGithubApp(props: {
    id: string;
    app: AgentGithubAppConnection;
  }): Promise<AgentProfile> {
    const appPath = this.githubAppPath(props.id);
    const response = await this.request({
      method: 'PUT',
      path: appPath,
      body: props.app,
      timeoutMs: this.verificationTimeoutMs,
    });
    const rejection = await this.readRejection(response);
    if (rejection !== null) {
      throw new GithubAppRejectedError({ path: appPath, rejection });
    }

    return this.endpoint.read({
      path: appPath,
      response,
      schema: agentProfileSchema,
    });
  }

  disconnectGithubApp(props: { id: string }): Promise<AgentProfile> {
    return this.send({
      method: 'DELETE',
      path: this.githubAppPath(props.id),
      schema: agentProfileSchema,
    });
  }

  private githubAppPath(id: string): string {
    return `${this.profilePath(id)}/github-app`;
  }

  private profilePath(id: string): string {
    return `${path}/${encodeURIComponent(id)}`;
  }

  private async send<T>(props: {
    method: string;
    path: string;
    body?: object;
    schema: z.ZodType<T>;
  }): Promise<T> {
    const response = await this.request(props);
    return this.endpoint.read({
      path: props.path,
      response,
      schema: props.schema,
    });
  }

  private request(props: {
    method: string;
    path: string;
    body?: object;
    timeoutMs?: number;
  }): Promise<Response> {
    const headers = new Headers({ accept: 'application/json' });
    const init: RequestInit = {
      method: props.method,
      credentials: 'include',
      headers,
      signal: AbortSignal.timeout(props.timeoutMs ?? this.timeoutMs),
    };

    if (props.body !== undefined) {
      headers.set('content-type', 'application/json');
      init.body = JSON.stringify(props.body);
    }

    return this.fetcher(this.endpoint.url(props.path), init);
  }

  /** Why a 422 refused the App, read from a copy so the response's body can still be read. */
  private async readRejection(
    response: Response,
  ): Promise<GithubAppRejection | null> {
    if (response.status !== 422) return null;

    const rejection = jsonTextSchema
      .pipe(githubAppRejectionSchema)
      .safeParse(await response.clone().text());
    return rejection.success ? rejection.data : null;
  }
}
