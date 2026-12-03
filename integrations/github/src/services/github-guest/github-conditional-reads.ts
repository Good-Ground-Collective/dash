import { z } from 'zod';

import { githubErrorStatusSchema } from '#src/contracts/github-error-status/github-error-status.ts';
import {
  type GithubResponseHeaders,
  githubResponseHeadersSchema,
} from '#src/contracts/github-guest/github-response-headers.ts';
import { GithubGuestCalls } from '#src/services/github-guest/github-guest-calls.ts';
import {
  type GithubGuestRoute,
  type GithubGuestTransport,
  OctokitGithubGuestTransport,
} from '#src/services/github-guest/github-guest-transport.ts';

/** What a read answered: the body, parsed with the schema the caller gave, and the headers that came with it. */
export interface ConditionalResponse<T> {
  data: T;
  headers: GithubResponseHeaders;
}

/** What a read that tells a refusal from an absence answered. */
export type ConditionalRead<T> =
  | ({ outcome: 'read' } & ConditionalResponse<T>)
  | { outcome: 'refused' }
  | { outcome: 'absent' };

/** Reads GitHub with a person's token, asking again only for what changed. */
export interface GithubConditionalReads {
  /** `scope` names whose reads these are, so one person's answer is never replayed for another. `accept` asks GitHub for another representation of the resource, remembered apart from the default one. The body is parsed with `schema` every time, whether GitHub sent it or Dash remembered it. */
  get<S extends z.ZodType>(props: {
    scope: string;
    route: GithubGuestRoute;
    parameters?: Record<string, string | number> | undefined;
    token: string;
    schema: S;
    accept?: string | undefined;
  }): Promise<ConditionalResponse<z.output<S>>>;

  /** Like `get`, but says `refused` when GitHub refuses the token the read (403) and `absent` when it has nothing there (404). Any other failure throws. */
  getOrRefusal<S extends z.ZodType>(props: {
    scope: string;
    route: GithubGuestRoute;
    parameters?: Record<string, string | number> | undefined;
    token: string;
    schema: S;
  }): Promise<ConditionalRead<z.output<S>>>;

  /** Like `get`, but null when GitHub refuses the token the read (403) or has nothing there (404). Any other failure throws. */
  getOrNothing<S extends z.ZodType>(props: {
    scope: string;
    route: GithubGuestRoute;
    parameters?: Record<string, string | number> | undefined;
    token: string;
    schema: S;
    accept?: string | undefined;
  }): Promise<ConditionalResponse<z.output<S>> | null>;
}

const etagGithubConditionalReadsPropsSchema = z.object({
  transport: z.custom<GithubGuestTransport>(
    (value) => value instanceof OctokitGithubGuestTransport,
  ),
  maxEntries: z
    .int()
    .positive()
    .default(2000)
    .describe(
      'The most answers kept, oldest first out, so a busy account cannot grow memory without bound.',
    ),
});

const notModifiedSchema = z.object({
  status: z.literal(304),
  response: z.object({ headers: githubResponseHeadersSchema }).optional(),
});

interface Remembered {
  etag: string;
  body: unknown;
  headers: GithubResponseHeaders;
}

interface Answer {
  body: unknown;
  headers: GithubResponseHeaders;
}

/**
 * Sends each read with the `ETag` of the last answer to it as `If-None-Match`, and answers
 * 304 from that remembered answer, which GitHub does not count against the token's rate
 * limit. Answers are remembered in memory under their scope, route and parameters, so a
 * restart only costs one full read of each. A 304 answers with the headers of the answer it
 * replays, such as `link`, overlaid with the ones it came with.
 */
export class EtagGithubConditionalReads implements GithubConditionalReads {
  private readonly transport: GithubGuestTransport;
  private readonly maxEntries: number;
  private readonly remembered = new Map<string, Remembered>();

  constructor(props: z.input<typeof etagGithubConditionalReadsPropsSchema>) {
    const parsed = etagGithubConditionalReadsPropsSchema.parse(props);
    this.transport = parsed.transport;
    this.maxEntries = parsed.maxEntries;
  }

  async get<S extends z.ZodType>(props: {
    scope: string;
    route: GithubGuestRoute;
    parameters?: Record<string, string | number> | undefined;
    token: string;
    schema: S;
    accept?: string | undefined;
  }): Promise<ConditionalResponse<z.output<S>>> {
    const key = JSON.stringify([
      props.scope,
      props.route,
      props.parameters,
      props.accept,
    ]);
    const answer = await this.answer({ key, ...props });
    return {
      data: props.schema.parse(answer.body),
      headers: answer.headers,
    };
  }

  async getOrNothing<S extends z.ZodType>(props: {
    scope: string;
    route: GithubGuestRoute;
    parameters?: Record<string, string | number> | undefined;
    token: string;
    schema: S;
    accept?: string | undefined;
  }): Promise<ConditionalResponse<z.output<S>> | null> {
    const read = await this.getOrRefusal(props);
    return read.outcome === 'read'
      ? { data: read.data, headers: read.headers }
      : null;
  }

  async getOrRefusal<S extends z.ZodType>(props: {
    scope: string;
    route: GithubGuestRoute;
    parameters?: Record<string, string | number> | undefined;
    token: string;
    schema: S;
  }): Promise<ConditionalRead<z.output<S>>> {
    try {
      return { outcome: 'read', ...(await this.get(props)) };
    } catch (error) {
      const status = githubErrorStatusSchema.safeParse(error).data?.status;
      if (status === 403) {
        return { outcome: 'refused' };
      }
      if (status === 404) {
        return { outcome: 'absent' };
      }
      throw error;
    }
  }

  private async answer(props: {
    key: string;
    route: GithubGuestRoute;
    parameters?: Record<string, string | number> | undefined;
    token: string;
    accept?: string | undefined;
  }): Promise<Answer> {
    const known = this.remembered.get(props.key);
    const headers = {
      ...GithubGuestCalls.authorization(props),
      ...EtagGithubConditionalReads.accepting(props.accept),
      ...EtagGithubConditionalReads.unlessChanged(known),
    };

    try {
      const answer = await GithubGuestCalls.call(async () => {
        try {
          const { data, headers: received } = await this.transport.get({
            route: props.route,
            parameters: props.parameters,
            headers,
          });
          return {
            body: data,
            headers: githubResponseHeadersSchema.parse(received),
          };
        } catch (error) {
          const notModified = notModifiedSchema.safeParse(error);
          if (notModified.success && known !== undefined) {
            return {
              body: known.body,
              headers: {
                ...known.headers,
                ...notModified.data.response?.headers,
              },
            };
          }
          throw error;
        }
      });
      this.remember({ key: props.key, ...answer });
      return answer;
    } catch (error) {
      if (githubErrorStatusSchema.safeParse(error).data?.status === 404) {
        this.remembered.delete(props.key);
      }
      throw error;
    }
  }

  private remember(props: {
    key: string;
    headers: GithubResponseHeaders;
    body: unknown;
  }): void {
    const etag = z.string().min(1).safeParse(props.headers['etag']);
    if (!etag.success) {
      return;
    }
    this.remembered.delete(props.key);
    this.remembered.set(props.key, {
      etag: etag.data,
      body: props.body,
      headers: props.headers,
    });
    for (const oldest of this.remembered.keys()) {
      if (this.remembered.size <= this.maxEntries) {
        break;
      }
      this.remembered.delete(oldest);
    }
  }

  private static accepting(accept: string | undefined): Record<string, string> {
    return accept === undefined ? {} : { accept };
  }

  private static unlessChanged(
    known: Remembered | undefined,
  ): Record<string, string> {
    return known === undefined ? {} : { 'if-none-match': known.etag };
  }
}
