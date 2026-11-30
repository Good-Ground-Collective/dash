import { z } from 'zod';

const fallbackWaitMs = 15 * 60 * 1000;
const rateLimitMessage = /API rate limit (?:already )?exceeded/iu;

const headerNumberSchema = z.coerce.number().int().nonnegative().optional();

const rateLimitHeadersSchema = z.object({
  'x-ratelimit-remaining': headerNumberSchema,
  'x-ratelimit-reset': headerNumberSchema,
  'retry-after': headerNumberSchema,
});

const httpErrorSchema = z.object({
  status: z.number(),
  response: z
    .object({ headers: rateLimitHeadersSchema })
    .optional()
    .describe('Absent when the failure never reached GitHub.'),
});

type RateLimitHeaders = z.infer<typeof rateLimitHeadersSchema>;

/**
 * Tells GitHub's two ways of saying the installation's budget is spent: a GraphQL error
 * (`RATE_LIMITED`, or "API rate limit exceeded" in its message) inside an HTTP 200, and an HTTP
 * 403 or 429 before any GraphQL is parsed. Both answer with when to try again, from GitHub's
 * `x-ratelimit-reset` or `retry-after` header, or a quarter of an hour on when it names none.
 */
export class GithubRateLimitSignal {
  /** When the budget is back, if `errors` from a parsed GraphQL envelope say it is spent. */
  static fromEnvelope(props: {
    errors: readonly { type?: string | undefined; message: string }[];
    headers: unknown;
    now: Date;
  }): Date | null {
    const spent = props.errors.some(
      ({ type, message }) =>
        type === 'RATE_LIMITED' || rateLimitMessage.test(message),
    );
    return spent
      ? GithubRateLimitSignal.resetAt({
          headers: rateLimitHeadersSchema.parse(props.headers),
          now: props.now,
        })
      : null;
  }

  /** When the budget is back, if `thrown` is an HTTP refusal for a spent budget. */
  static fromHttpError(props: { thrown: unknown; now: Date }): Date | null {
    const parsed = httpErrorSchema.safeParse(props.thrown);
    if (!parsed.success) {
      return null;
    }
    const { status, response } = parsed.data;
    const headers = response?.headers ?? {};
    const spent =
      status === 429 ||
      (status === 403 &&
        (headers['x-ratelimit-remaining'] === 0 ||
          headers['retry-after'] !== undefined));
    return spent
      ? GithubRateLimitSignal.resetAt({ headers, now: props.now })
      : null;
  }

  private static resetAt(props: {
    headers: RateLimitHeaders;
    now: Date;
  }): Date {
    const { headers, now } = props;
    if (headers['retry-after'] !== undefined) {
      return new Date(now.getTime() + headers['retry-after'] * 1000);
    }
    if (headers['x-ratelimit-reset'] !== undefined) {
      return new Date(headers['x-ratelimit-reset'] * 1000);
    }
    return new Date(now.getTime() + fallbackWaitMs);
  }
}
