import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';
import {
  type MyWorkspaces,
  myWorkspacesSchema,
} from '#lib/api/workspaces/workspace-contracts.ts';

export const httpWorkspacesPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
});

export type HttpWorkspacesProps = z.input<typeof httpWorkspacesPropsSchema>;

/** The signed-in person's workspaces, and which one they act in. */
export interface Workspaces {
  mine(): Promise<MyWorkspaces>;
  switchTo(workspaceId: string): Promise<void>;
}

/** Calls Mission Control's `/api/workspaces` with credentials. Failures are `MissionControlError`s. */
export class HttpWorkspaces implements Workspaces {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;

  constructor(props: HttpWorkspacesProps) {
    const valid = httpWorkspacesPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
  }

  async mine(): Promise<MyWorkspaces> {
    const path = 'api/workspaces/mine';
    const response = await this.fetcher(this.endpoint.url(path), {
      credentials: 'include',
      headers: { accept: 'application/json' },
    });

    return this.endpoint.read({ path, response, schema: myWorkspacesSchema });
  }

  async switchTo(workspaceId: string): Promise<void> {
    const path = 'api/workspaces/active';
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'POST',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ workspaceId }),
    });

    await this.endpoint.readNoContent({ path, response });
  }

  /** For the page: global `fetch`, which sends the person's Mission Control session cookie because every call sets `credentials: 'include'`. */
  static inBrowser(props: { baseUrl: string }): HttpWorkspaces {
    return new HttpWorkspaces({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
