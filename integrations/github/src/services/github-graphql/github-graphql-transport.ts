import {
  type GithubGraphqlData,
  githubGraphqlEnvelopeSchema,
  type GithubGraphqlVariables,
} from '#src/contracts/github-activity-response.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import { GithubGraphqlError } from '#src/errors.ts';

/** Sends one GraphQL document under a token and reads GitHub's envelope, whichever kind of token it is. */
export class GithubGraphqlTransport {
  private readonly request: GithubRequest;

  constructor(props: { request: GithubRequest }) {
    this.request = props.request;
  }

  /** Errors whose `type` is in `tolerate` leave the rest of the data usable; any other error throws a `GithubGraphqlError`. */
  async send(props: {
    token: string;
    query: string;
    variables: GithubGraphqlVariables;
    tolerate?: ReadonlySet<string> | undefined;
  }): Promise<GithubGraphqlData> {
    const { data } = await this.request('POST /graphql', {
      headers: { authorization: `token ${props.token}` },
      query: props.query,
      variables: props.variables,
    });
    const envelope = githubGraphqlEnvelopeSchema.parse(data);
    const fatal = (envelope.errors ?? []).filter(
      ({ type }) => type === undefined || !props.tolerate?.has(type),
    );
    if (
      envelope.data === null ||
      envelope.data === undefined ||
      fatal.length > 0
    ) {
      throw new GithubGraphqlError({
        messages: fatal.map(({ message }) => message),
      });
    }
    return envelope.data;
  }
}
