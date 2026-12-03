import {
  type GithubGraphqlData,
  githubGraphqlEnvelopeSchema,
  type GithubGraphqlVariables,
} from '#src/contracts/github-activity-response.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import { GithubGraphqlError, GithubRateLimitedError } from '#src/errors.ts';
import type { GithubNestedTolerance } from '#src/services/github-graphql/github-nested-tolerance.ts';
import { GithubRateLimitSignal } from '#src/services/github-graphql/github-rate-limit-signal.ts';

/** Sends one GraphQL document under a token and reads GitHub's envelope, whichever kind of token it is. */
export class GithubGraphqlTransport {
  private readonly request: GithubRequest;

  constructor(props: { request: GithubRequest }) {
    this.request = props.request;
  }

  /**
   * Errors whose `type` is in `tolerate`, or that `tolerateNested` accepts at their depth,
   * leave the rest of the data usable; any other error throws a `GithubGraphqlError`. An answer or refusal that says the token's budget is spent
   * throws a `GithubRateLimitedError` carrying when it is back.
   */
  async send(props: {
    token: string;
    query: string;
    variables: GithubGraphqlVariables;
    tolerate?: ReadonlySet<string> | undefined;
    tolerateNested?: GithubNestedTolerance | undefined;
  }): Promise<GithubGraphqlData> {
    let response;
    try {
      response = await this.request('POST /graphql', {
        headers: { authorization: `token ${props.token}` },
        query: props.query,
        variables: props.variables,
      });
    } catch (thrown) {
      const resetAt = GithubRateLimitSignal.fromHttpError({
        thrown,
        now: new Date(),
      });
      if (resetAt !== null) {
        throw new GithubRateLimitedError({ resetAt, cause: thrown });
      }
      throw thrown;
    }

    const envelope = githubGraphqlEnvelopeSchema.parse(response.data);
    const resetAt = GithubRateLimitSignal.fromEnvelope({
      errors: envelope.errors ?? [],
      headers: response.headers,
      now: new Date(),
    });
    if (resetAt !== null) {
      throw new GithubRateLimitedError({ resetAt });
    }
    const fatal = (envelope.errors ?? []).filter(
      ({ type, path }) =>
        type === undefined ||
        !(
          props.tolerate?.has(type) === true ||
          (props.tolerateNested?.types.has(type) === true &&
            (path?.length ?? 0) > props.tolerateNested.deeperThan)
        ),
    );
    if (
      envelope.data === null ||
      envelope.data === undefined ||
      fatal.length > 0
    ) {
      throw new GithubGraphqlError({
        messages: fatal.map(({ message }) => message),
        types: fatal.flatMap(({ type }) => (type === undefined ? [] : [type])),
      });
    }
    return envelope.data;
  }
}
