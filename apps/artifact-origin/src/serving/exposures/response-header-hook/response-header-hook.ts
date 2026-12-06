import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import type { ResponseHeaders } from '#src/serving/definitions/response-headers/response-headers.ts';

const responseHeaderHookPropsSchema = z.object({
  headers: z.custom<ResponseHeaders>(),
});

/** Stamps the security headers on every response the app sends, errors and unknown paths included, and strips any cookie a response was about to set. */
export class ResponseHeaderHook {
  private readonly headers: ResponseHeaders;

  constructor(props: z.input<typeof responseHeaderHookPropsSchema>) {
    this.headers = responseHeaderHookPropsSchema.parse(props).headers;
  }

  register(app: FastifyInstance): void {
    app.addHook('onSend', async (request, reply, payload) => {
      reply.headers(
        request.routeOptions.url === '/t/:file'
          ? this.headers.forThumbnail()
          : this.headers.forResponse(),
      );
      reply.removeHeader('set-cookie');
      return payload;
    });
  }
}
