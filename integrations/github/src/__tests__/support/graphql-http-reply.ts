import type { GithubJson } from '#src/__tests__/support/fake-github.ts';

/** An answer with its own status and headers, such as a 403 with `x-ratelimit-reset`. */
export class GraphqlHttpReply {
  readonly status: number;
  readonly headers: Record<string, string>;
  readonly body: GithubJson;

  constructor(props: {
    status: number;
    headers: Record<string, string>;
    body: GithubJson;
  }) {
    this.status = props.status;
    this.headers = props.headers;
    this.body = props.body;
  }
}
