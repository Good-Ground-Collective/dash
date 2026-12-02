import { z } from 'zod';
import {
  type FilteredMention,
  type FilteredMentions,
  filteredMentionSchema,
  filteredMentionsSchema,
  type MentionClassificationReport,
  mentionClassificationReportSchema,
  type MentionOverrideChoice,
} from '#lib/api/mentions/mention-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

export const httpMentionClassificationPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(5000)
    .describe(
      'Everything here is read from what Mission Control stored, so none of it waits on the model.',
    ),
});

export type HttpMentionClassificationProps = z.input<
  typeof httpMentionClassificationPropsSchema
>;

/** What Mission Control's classifier made of the signed-in person's mentions, and the month's budget for judging them. Failures are `MissionControlError`s. */
export interface MentionClassificationClient {
  /** Where the month's budget stands, and whether mentions are being shown without being judged. */
  readReport(): Promise<MentionClassificationReport>;
  /** What was judged, newest first, shown or not. */
  readFiltered(): Promise<FilteredMentions>;
  /** Shows a hidden mention anyway, or hides a shown one, and answers it as it now stands. The choice is kept. */
  choose(props: {
    id: string;
    decision: MentionOverrideChoice;
  }): Promise<FilteredMention>;
}

/** Calls Mission Control's `GET /mentions/classification`, `GET /mentions/filtered` and `PUT /mentions/:id/override` with credentials. */
export class HttpMentionClassification implements MentionClassificationClient {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpMentionClassificationProps) {
    const valid = httpMentionClassificationPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async readReport(): Promise<MentionClassificationReport> {
    const path = 'mentions/classification';
    return this.endpoint.read({
      path,
      response: await this.send({ path }),
      schema: mentionClassificationReportSchema,
    });
  }

  async readFiltered(): Promise<FilteredMentions> {
    const path = 'mentions/filtered';
    return this.endpoint.read({
      path,
      response: await this.send({ path }),
      schema: filteredMentionsSchema,
    });
  }

  async choose(props: {
    id: string;
    decision: MentionOverrideChoice;
  }): Promise<FilteredMention> {
    const path = `mentions/${encodeURIComponent(props.id)}/override`;
    return this.endpoint.read({
      path,
      response: await this.send({
        path,
        method: 'PUT',
        body: JSON.stringify({ decision: props.decision }),
      }),
      schema: filteredMentionSchema,
    });
  }

  private async send(props: {
    path: string;
    method?: string;
    body?: string;
  }): Promise<Response> {
    const init: RequestInit = {
      method: props.method ?? 'GET',
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    };
    if (props.body !== undefined) {
      init.headers = {
        accept: 'application/json',
        'content-type': 'application/json',
      };
      init.body = props.body;
    }
    return this.fetcher(this.endpoint.url(props.path), init);
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpMentionClassification {
    return new HttpMentionClassification({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
