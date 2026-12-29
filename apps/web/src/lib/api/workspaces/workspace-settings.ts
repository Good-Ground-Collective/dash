import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';
import {
  type WorkspaceSettingOverrides,
  type WorkspaceSettingsView,
  workspaceSettingsViewSchema,
} from '#lib/api/workspaces/workspace-settings-contracts.ts';

export const httpWorkspaceSettingsPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z.number().int().positive().default(5000),
});

export type HttpWorkspaceSettingsProps = z.input<
  typeof httpWorkspaceSettingsPropsSchema
>;

/**
 * The active workspace's budgets, briefing model, briefing hours and time zone. Failures are
 * `MissionControlError`s.
 */
export interface WorkspaceSettingsClient {
  read(): Promise<WorkspaceSettingsView>;
  /** Replaces every override, where `null` goes back to the default. */
  save(overrides: WorkspaceSettingOverrides): Promise<WorkspaceSettingsView>;
}

/** Calls Mission Control's `GET` and `PUT /api/workspaces/settings` with credentials. */
export class HttpWorkspaceSettings implements WorkspaceSettingsClient {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpWorkspaceSettingsProps) {
    const valid = httpWorkspaceSettingsPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async read(): Promise<WorkspaceSettingsView> {
    return this.send({ method: 'GET' });
  }

  async save(
    overrides: WorkspaceSettingOverrides,
  ): Promise<WorkspaceSettingsView> {
    return this.send({ method: 'PUT', body: JSON.stringify(overrides) });
  }

  private async send(
    request: Pick<RequestInit, 'method' | 'body'>,
  ): Promise<WorkspaceSettingsView> {
    const path = 'api/workspaces/settings';
    const headers = new Headers({ accept: 'application/json' });
    if (request.body !== undefined) {
      headers.set('content-type', 'application/json');
    }
    const response = await this.fetcher(this.endpoint.url(path), {
      ...request,
      credentials: 'include',
      headers,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path,
      response,
      schema: workspaceSettingsViewSchema,
    });
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpWorkspaceSettings {
    return new HttpWorkspaceSettings({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
