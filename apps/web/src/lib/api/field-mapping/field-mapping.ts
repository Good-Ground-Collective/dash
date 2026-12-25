import { z } from 'zod';
import {
  type FieldChoice,
  type FieldMappings,
  type FieldMappingScope,
  type FieldMappingTarget,
  type MappableField,
  type PriorityOverride,
  fieldMappingFieldsSchema,
  fieldMappingsSchema,
} from '#lib/api/field-mapping/field-mapping-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

export const httpFieldMappingPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z.number().int().positive().default(5000),
  fieldsTimeoutMs: z
    .number()
    .int()
    .positive()
    .default(20_000)
    .describe(
      'Mission Control asks the tracker for its fields, so they take longer.',
    ),
});

export type HttpFieldMappingProps = z.input<typeof httpFieldMappingPropsSchema>;

/**
 * The priority and due date mapping of a person’s GitHub organizations and Jira spaces. Every call
 * rejects with a `MissionControlError` carrying Mission Control’s code when it refuses. Every
 * change answers the mappings as they are afterwards.
 */
export interface FieldMappingClient {
  list(): Promise<FieldMappings>;
  /** What the scope's priority and due date can be mapped to. */
  fields(scope: FieldMappingScope): Promise<MappableField[]>;
  setChoice(choice: FieldChoice): Promise<FieldMappings>;
  setValue(override: PriorityOverride): Promise<FieldMappings>;
  reset(target: FieldMappingTarget): Promise<FieldMappings>;
}

const path = 'objectives/field-mapping';

/** Calls Mission Control’s `/objectives/field-mapping` with credentials. */
export class HttpFieldMapping implements FieldMappingClient {
  private readonly endpoint: MissionControlEndpoint;
  private readonly props: z.output<typeof httpFieldMappingPropsSchema>;

  constructor(props: HttpFieldMappingProps) {
    this.props = httpFieldMappingPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({
      baseUrl: this.props.baseUrl,
    });
  }

  async list(): Promise<FieldMappings> {
    return this.call({ method: 'GET' });
  }

  async fields(scope: FieldMappingScope): Promise<MappableField[]> {
    const answer = await this.send({
      path: `${path}/fields`,
      method: 'GET',
      query: {
        connectionId: scope.connectionId,
        scopeNodeId: scope.scopeNodeId,
      },
      timeoutMs: this.props.fieldsTimeoutMs,
      schema: fieldMappingFieldsSchema,
    });
    return answer.fields;
  }

  async setChoice(choice: FieldChoice): Promise<FieldMappings> {
    return this.call({
      method: 'PUT',
      body: { setting: 'field', ...choice },
    });
  }

  async setValue(override: PriorityOverride): Promise<FieldMappings> {
    return this.call({
      method: 'PUT',
      body: { setting: 'value', ...override },
    });
  }

  async reset(target: FieldMappingTarget): Promise<FieldMappings> {
    return this.call({ method: 'DELETE', query: { ...target } });
  }

  private async call(props: {
    method: 'GET' | 'PUT' | 'DELETE';
    body?: object;
    query?: Record<string, string>;
  }): Promise<FieldMappings> {
    return this.send({
      ...props,
      path,
      timeoutMs: this.props.timeoutMs,
      schema: fieldMappingsSchema,
    });
  }

  private async send<T>(props: {
    path: string;
    method: 'GET' | 'PUT' | 'DELETE';
    body?: object;
    query?: Record<string, string>;
    timeoutMs: number;
    schema: z.ZodType<T>;
  }): Promise<T> {
    const url = this.endpoint.url(props.path);
    const headers = new Headers({ accept: 'application/json' });
    const init: RequestInit = {
      method: props.method,
      credentials: 'include',
      headers,
      signal: AbortSignal.timeout(props.timeoutMs),
    };

    if (props.query !== undefined) {
      url.search = new URLSearchParams(props.query).toString();
    }
    if (props.body !== undefined) {
      headers.set('content-type', 'application/json');
      init.body = JSON.stringify(props.body);
    }

    const response = await this.props.fetch(url, init);
    return this.endpoint.read({
      path: props.path,
      response,
      schema: props.schema,
    });
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpFieldMapping {
    return new HttpFieldMapping({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
