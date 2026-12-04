import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';
import {
  type TicketLinkRules,
  ticketLinkRulesSchema,
} from '#lib/api/ticket-links/ticket-links-contracts.ts';

export const httpTicketLinksPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(5000)
    .describe(
      'Ticket links are stored by Mission Control, so they never wait on GitHub.',
    ),
});

export type HttpTicketLinksProps = z.input<typeof httpTicketLinksPropsSchema>;

/**
 * The ticket link rules of each of the signed-in person's GitHub connections. Every answer is
 * the connection's whole list afterwards. Failures are `MissionControlError`s: code
 * `CONNECTION_NOT_FOUND` (404) for a connection that is not theirs, `TICKET_LINK_PREFIX_TAKEN`
 * (409) for a prefix already in the list, `TICKET_LINK_RULE_NOT_FOUND` (404) for a rule that
 * is not there, and a 400 for a prefix or template Mission Control refuses.
 */
export interface TicketLinksClient {
  read(props: { connectionId: string }): Promise<TicketLinkRules>;
  add(props: {
    connectionId: string;
    prefix: string;
    urlTemplate: string;
  }): Promise<TicketLinkRules>;
  remove(props: {
    connectionId: string;
    ruleId: string;
  }): Promise<TicketLinkRules>;
}

/** Calls Mission Control's `/integrations/github/connections/:connectionId/ticket-links` routes with credentials, straight from the browser. */
export class HttpTicketLinks implements TicketLinksClient {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpTicketLinksProps) {
    const valid = httpTicketLinksPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async read(props: { connectionId: string }): Promise<TicketLinkRules> {
    return this.call({
      path: HttpTicketLinks.path(props.connectionId),
      init: {},
    });
  }

  async add(props: {
    connectionId: string;
    prefix: string;
    urlTemplate: string;
  }): Promise<TicketLinkRules> {
    return this.call({
      path: HttpTicketLinks.path(props.connectionId),
      init: {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          prefix: props.prefix,
          urlTemplate: props.urlTemplate,
        }),
      },
    });
  }

  async remove(props: {
    connectionId: string;
    ruleId: string;
  }): Promise<TicketLinkRules> {
    return this.call({
      path: `${HttpTicketLinks.path(props.connectionId)}/${encodeURIComponent(props.ruleId)}`,
      init: { method: 'DELETE' },
    });
  }

  private async call(props: {
    path: string;
    init: RequestInit;
  }): Promise<TicketLinkRules> {
    const response = await this.fetcher(this.endpoint.url(props.path), {
      ...props.init,
      credentials: 'include',
      headers: { accept: 'application/json', ...props.init.headers },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path: props.path,
      response,
      schema: ticketLinkRulesSchema,
    });
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpTicketLinks {
    return new HttpTicketLinks({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }

  private static path(connectionId: string): string {
    return `integrations/github/connections/${encodeURIComponent(connectionId)}/ticket-links`;
  }
}
