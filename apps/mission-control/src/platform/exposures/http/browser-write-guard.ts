import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import {
  UnsupportedWriteMediaTypeError,
  UntrustedOriginError,
} from '#src/platform/errors.ts';

const browserWriteGuardPropsSchema = z.object({
  origins: z
    .array(z.string())
    .readonly()
    .describe(
      'The web origins allowed to write, as the CORS allowlist has them.',
    ),
});

/**
 * Guards a plain Fastify route that a signed-in browser writes to, which has no CSRF check of its
 * own: the request must be JSON and must come from one of Dash's web origins. A request with no
 * `Origin` header is refused, since a browser always sends one with a write.
 */
export class BrowserWriteGuard {
  private readonly origins: readonly string[];

  constructor(props: z.input<typeof browserWriteGuardPropsSchema>) {
    this.origins = browserWriteGuardPropsSchema.parse(props).origins;
  }

  /** A Fastify `onRequest` hook, so it runs before the body is read. Rejects with `UnsupportedWriteMediaTypeError` (415) or `UntrustedOriginError` (403). */
  hook(): (request: FastifyRequest) => Promise<void> {
    return async (request) => {
      const mediaType = (request.headers['content-type'] ?? '')
        .split(';')[0]
        ?.trim()
        .toLowerCase();
      if (mediaType !== 'application/json') {
        throw new UnsupportedWriteMediaTypeError();
      }

      const origin = request.headers.origin;
      if (origin === undefined || !this.origins.includes(origin)) {
        throw new UntrustedOriginError();
      }
    };
  }
}
