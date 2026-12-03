import { request } from '@octokit/request';
import { z } from 'zod';

import type { GithubRequest } from '#src/contracts/github-request.ts';
import { OctokitGithubGuestTransport } from '#src/services/github-guest/github-guest-transport.ts';

export interface GuestCall {
  method: string;
  path: string;
  query: URLSearchParams;
  authorization: string | null;
  ifNoneMatch: string | null;
  accept: string | null;
  body: string | null;
}

export type GuestJson =
  | string
  | number
  | boolean
  | null
  | readonly GuestJson[]
  | { readonly [key: string]: GuestJson };

export interface GuestReply {
  status?: number;
  headers?: Record<string, string>;
  body: GuestJson;
}

type Reply = (call: GuestCall) => GuestReply;

/**
 * Stands in for api.github.com behind `@octokit/request`'s `fetch`, so no test reaches GitHub.
 * A route that names an `etag` answers 304 to a request that sends it back as `If-None-Match`,
 * as GitHub does. Unrouted calls answer 404.
 */
export class FakeGuestGithub {
  readonly calls: GuestCall[] = [];
  readonly request: GithubRequest;
  readonly transport: OctokitGithubGuestTransport;
  private readonly routes = new Map<string, Reply>();

  constructor() {
    this.request = request.defaults({
      headers: { 'user-agent': 'dash-test' },
      request: {
        fetch: async (input: string | URL, init: RequestInit) =>
          this.answer({ input, init }),
      },
    });
    this.transport = new OctokitGithubGuestTransport({ request: this.request });
  }

  on(props: { method: string; path: string; reply: Reply | GuestReply }): this {
    const { reply } = props;
    this.routes.set(
      `${props.method} ${props.path}`,
      reply instanceof Function ? reply : () => reply,
    );
    return this;
  }

  callsTo(props: { method: string; path: string }): GuestCall[] {
    return this.calls.filter(
      (call) => call.method === props.method && call.path === props.path,
    );
  }

  private answer(props: { input: string | URL; init: RequestInit }): Response {
    const url = new URL(props.input);
    const headers = new Headers(props.init.headers);
    const method = props.init.method ?? 'GET';
    const body = props.init.body;
    const call: GuestCall = {
      method,
      path: decodeURIComponent(url.pathname),
      query: url.searchParams,
      authorization: headers.get('authorization'),
      ifNoneMatch: headers.get('if-none-match'),
      accept: headers.get('accept'),
      body: z.string().nullish().parse(body) ?? null,
    };
    this.calls.push(call);

    const reply = this.routes.get(`${method} ${call.path}`);
    if (reply === undefined) {
      return Response.json({ message: 'Not Found' }, { status: 404 });
    }
    const answer = reply(call);
    const etag = answer.headers?.['etag'];
    if (etag !== undefined && call.ifNoneMatch === etag) {
      return new Response(null, { status: 304, headers: answer.headers ?? {} });
    }
    return Response.json(answer.body, {
      status: answer.status ?? 200,
      headers: answer.headers ?? {},
    });
  }
}
