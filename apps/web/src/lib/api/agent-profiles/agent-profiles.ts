import { z } from 'zod';
import {
  type AgentProfile,
  type AgentProfileBenchAssignment,
  type AgentProfileChanges,
  agentProfileListSchema,
  agentProfileSchema,
} from '#lib/api/agent-profiles/agent-profile-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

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
});

export type HttpAgentProfilesProps = z.input<
  typeof httpAgentProfilesPropsSchema
>;

/**
 * The signed-in person's agent profiles. Failures are `MissionControlError`s: `SIGN_IN_REQUIRED`
 * when signed out, `AGENT_PROFILE_NOT_FOUND` (404) for a profile the person doesn't own,
 * `AGENT_PROFILE_NAME_TAKEN` (409) and `BENCH_NOT_FOUND` for a bench that isn't theirs.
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
}

/** Calls Mission Control's `/api/agent-profiles` routes with credentials, from the web server. */
export class HttpAgentProfiles implements AgentProfilesClient {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpAgentProfilesProps) {
    const valid = httpAgentProfilesPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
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

  private profilePath(id: string): string {
    return `${path}/${encodeURIComponent(id)}`;
  }

  private async send<T>(props: {
    method: string;
    path: string;
    body?: object;
    schema: z.ZodType<T>;
  }): Promise<T> {
    const headers = new Headers({ accept: 'application/json' });
    const init: RequestInit = {
      method: props.method,
      credentials: 'include',
      headers,
      signal: AbortSignal.timeout(this.timeoutMs),
    };

    if (props.body !== undefined) {
      headers.set('content-type', 'application/json');
      init.body = JSON.stringify(props.body);
    }

    const response = await this.fetcher(this.endpoint.url(props.path), init);
    return this.endpoint.read({
      path: props.path,
      response,
      schema: props.schema,
    });
  }
}
