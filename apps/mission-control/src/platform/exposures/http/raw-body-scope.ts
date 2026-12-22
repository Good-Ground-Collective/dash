import { z } from 'zod';

import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';

/** The body schema of a route that takes its raw bytes: a `Buffer`. A request without a body reaches the handler without one, so it becomes an empty buffer, which the route's own checks then refuse. */
export const rawBodySchema = z.instanceof(Buffer).catch(Buffer.alloc(0));

/** Routes that take a request body as its raw bytes instead of parsed JSON. */
export class RawBodyScope {
  /** Registers `routes` in their own scope, whose only body parser keeps the bytes of requests of `contentType` as a `Buffer` of at most `bodyLimitBytes`. `'*'` takes any content type. */
  static register(props: {
    app: ZodFastifyInstance;
    contentType: string;
    bodyLimitBytes: number;
    routes: (scope: ZodFastifyInstance) => void;
  }): void {
    void props.app.register(async (scope) => {
      scope.removeAllContentTypeParsers();
      scope.addContentTypeParser(
        props.contentType,
        { parseAs: 'buffer', bodyLimit: props.bodyLimitBytes },
        (_request, body, done) => {
          done(null, body);
        },
      );
      props.routes(scope);
    });
  }
}
