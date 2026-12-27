import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';
import {
  type TrackerMapping,
  type TrackerMappingSummaries,
  trackerMappingSchema,
  trackerMappingSummariesSchema,
  type TrackerFieldChange,
  type TrackerPriorityChange,
  type TrackerStageChange,
} from '#lib/api/tracker-mappings/tracker-mapping-contracts.ts';

export const httpTrackerMappingsPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(20_000)
    .describe(
      'Reading one mapping has Mission Control ask the tracker for its fields, so this allows more than a plain read.',
    ),
});

export type HttpTrackerMappingsProps = z.input<
  typeof httpTrackerMappingsPropsSchema
>;

/**
 * The workspace's mappings of GitHub organizations and Jira spaces. Every call rejects with a
 * `MissionControlError` carrying Mission Control's code when it refuses, `VALUE_ALREADY_MAPPED`
 * (409) for a value another row holds. Every change answers the mapping as it is afterwards.
 */
export interface TrackerMappings {
  list(): Promise<TrackerMappingSummaries>;
  get(mappingId: string): Promise<TrackerMapping>;
  /** Replaces one stage row. */
  setStage(change: TrackerStageChange): Promise<TrackerMapping>;
  /** Chooses the priority field, dropping the P rows of the field read before. */
  setPriorityField(change: TrackerFieldChange): Promise<TrackerMapping>;
  /** Replaces one P row. */
  setPriority(change: TrackerPriorityChange): Promise<TrackerMapping>;
  setDueDateField(change: TrackerFieldChange): Promise<TrackerMapping>;
}

/** Calls Mission Control's `/objectives/mappings` with credentials. */
export class HttpTrackerMappings implements TrackerMappings {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpTrackerMappingsProps) {
    const valid = httpTrackerMappingsPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async list(): Promise<TrackerMappingSummaries> {
    return this.call({
      method: 'GET',
      path: 'objectives/mappings',
      schema: trackerMappingSummariesSchema,
    });
  }

  async get(mappingId: string): Promise<TrackerMapping> {
    return this.call({
      method: 'GET',
      path: `objectives/mappings/${z.uuid().parse(mappingId)}`,
      schema: trackerMappingSchema,
    });
  }

  async setStage(change: TrackerStageChange): Promise<TrackerMapping> {
    const { mappingId, stage, values, source } = change;
    return this.put({
      mappingId,
      path: `stages/${stage}`,
      body: { values, source },
    });
  }

  async setPriorityField(change: TrackerFieldChange): Promise<TrackerMapping> {
    const { mappingId, field } = change;
    return this.put({ mappingId, path: 'priority', body: { field } });
  }

  async setPriority(change: TrackerPriorityChange): Promise<TrackerMapping> {
    const { mappingId, priority, values } = change;
    return this.put({
      mappingId,
      path: `priority/${priority}`,
      body: { values },
    });
  }

  async setDueDateField(change: TrackerFieldChange): Promise<TrackerMapping> {
    const { mappingId, field } = change;
    return this.put({ mappingId, path: 'due-date', body: { field } });
  }

  private async put(props: {
    mappingId: string;
    path: string;
    body: object;
  }): Promise<TrackerMapping> {
    const mappingId = z.uuid().parse(props.mappingId);
    return this.call({
      method: 'PUT',
      path: `objectives/mappings/${mappingId}/${props.path}`,
      body: props.body,
      schema: trackerMappingSchema,
    });
  }

  private async call<T>(props: {
    method: 'GET' | 'PUT';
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

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpTrackerMappings {
    return new HttpTrackerMappings({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
