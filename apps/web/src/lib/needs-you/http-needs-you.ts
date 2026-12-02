import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';
import {
  type FilteredMention,
  filteredMentionSchema,
} from '#lib/api/mentions/mention-contracts.ts';
import {
  type AgentNeedsYouItem,
  agentNeedsYouItemSchema,
  type NeedsYouItem,
  needsYouItemsSchema,
} from '#lib/needs-you/needs-you-contracts.ts';

export const httpNeedsYouPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z.number().int().positive().default(3000),
});

export type HttpNeedsYouProps = z.input<typeof httpNeedsYouPropsSchema>;

/** What is waiting on the signed-in person. */
export interface NeedsYouReads {
  /** Open items, newest first, at most the 100 newest. Rejects with a `MissionControlError` when signed out. */
  listOpen(): Promise<NeedsYouItem[]>;
}

/** What the signed-in person can do about an item. */
export interface NeedsYouDismissals {
  /** Clears a lost agent's item for good, as the Agents page's Dismiss does, and answers it resolved. Rejects with a `MissionControlError` when Mission Control refuses, or with a network error when it can't be reached. */
  dismiss(props: { id: string }): Promise<AgentNeedsYouItem>;
  /** Hides the mention behind a Needs you item for good, with the same Hide as Settings → Filtered mentions, so it stays closed however the mention is edited. Rejects with a `MissionControlError` when Mission Control refuses, or with a network error when it can't be reached. */
  dismissMention(props: {
    provider: string;
    externalId: string;
  }): Promise<FilteredMention>;
}

/** Calls Mission Control's `GET /api/needs-you`, `POST /api/needs-you/:id/dismiss` and `POST /mentions/dismiss` with credentials. */
export class HttpNeedsYou implements NeedsYouReads, NeedsYouDismissals {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpNeedsYouProps) {
    const valid = httpNeedsYouPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async listOpen(): Promise<NeedsYouItem[]> {
    const list = await this.getJson({
      path: 'api/needs-you',
      schema: needsYouItemsSchema,
    });
    return list.items;
  }

  async dismiss(props: { id: string }): Promise<AgentNeedsYouItem> {
    const path = `api/needs-you/${encodeURIComponent(props.id)}/dismiss`;
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'POST',
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path,
      response,
      schema: agentNeedsYouItemSchema,
    });
  }

  async dismissMention(props: {
    provider: string;
    externalId: string;
  }): Promise<FilteredMention> {
    const path = 'mentions/dismiss';
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'POST',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        provider: props.provider,
        externalId: props.externalId,
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path,
      response,
      schema: filteredMentionSchema,
    });
  }

  private async getJson<T>(props: {
    path: string;
    schema: z.ZodType<T>;
  }): Promise<T> {
    const { path } = props;
    const response = await this.fetcher(this.endpoint.url(path), {
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({ path, response, schema: props.schema });
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpNeedsYou {
    return new HttpNeedsYou({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
