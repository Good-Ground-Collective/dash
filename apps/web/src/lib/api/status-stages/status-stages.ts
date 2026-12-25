import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';
import {
  type StatusStages,
  type StatusStageTarget,
  type WorkItemStage,
  statusStagesSchema,
} from '#lib/api/status-stages/status-stage-contracts.ts';

export const httpStatusStagesPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(5000)
    .describe(
      'Statuses are read from what Mission Control stored, so they never wait on the tracker.',
    ),
});

export type HttpStatusStagesProps = z.input<typeof httpStatusStagesPropsSchema>;

/** The stages a workspace gives its trackers’ statuses. Every call rejects with a `MissionControlError` carrying Mission Control’s code when it refuses, `STATUS_NOT_FOUND` (404) for a status outside the active workspace’s connections. */
export interface StatusStageChanges {
  list(): Promise<StatusStages>;
  /** Answers the lists as they are afterwards. */
  change(
    props: StatusStageTarget & { stage: WorkItemStage },
  ): Promise<StatusStages>;
  /** Puts the status back in its default stage and answers the lists as they are afterwards. */
  reset(props: StatusStageTarget): Promise<StatusStages>;
}

/** Calls Mission Control’s `/objectives/status-stages` with credentials. */
export class HttpStatusStages implements StatusStageChanges {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpStatusStagesProps) {
    const valid = httpStatusStagesPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async list(): Promise<StatusStages> {
    return this.call({ method: 'GET' });
  }

  async change(
    props: StatusStageTarget & { stage: WorkItemStage },
  ): Promise<StatusStages> {
    return this.call({ method: 'PUT', body: props });
  }

  async reset(props: StatusStageTarget): Promise<StatusStages> {
    return this.call({ method: 'DELETE', query: props });
  }

  private async call(props: {
    method: 'GET' | 'PUT' | 'DELETE';
    body?: object;
    query?: StatusStageTarget;
  }): Promise<StatusStages> {
    const path = 'objectives/status-stages';
    const url = this.endpoint.url(path);
    const headers = new Headers({ accept: 'application/json' });
    const init: RequestInit = {
      method: props.method,
      credentials: 'include',
      headers,
      signal: AbortSignal.timeout(this.timeoutMs),
    };
    if (props.query !== undefined) {
      url.search = new URLSearchParams({ ...props.query }).toString();
    }
    if (props.body !== undefined) {
      headers.set('content-type', 'application/json');
      init.body = JSON.stringify(props.body);
    }
    const response = await this.fetcher(url, init);
    return this.endpoint.read({ path, response, schema: statusStagesSchema });
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpStatusStages {
    return new HttpStatusStages({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
