import { z } from 'zod';

export const routeWritesSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('browser'),
    exceptPaths: z
      .array(z.string())
      .readonly()
      .optional()
      .describe(
        'Exact paths under this route that callers without a browser use, which the guard lets through.',
      ),
  }),
  z.object({
    kind: z.literal('machine'),
    reason: z
      .string()
      .regex(/^[^\r\n]+$/u, 'Give the reason on one line')
      .describe('Why no browser calls this route, and what does instead.'),
  }),
]);

/** Who calls a state-changing route: a signed-in browser, which is guarded by origin, or a machine with a key or signature. */
export type RouteWriteDeclaration = z.input<typeof routeWritesSchema>;

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Required on every `POST`, `PUT`, `PATCH` and `DELETE` route: `HttpServer` refuses to register one that doesn't say who calls it. */
    writes?: RouteWriteDeclaration;
  }
}

/** The `config` a route declares to say who writes to it. */
export type RouteWriteConfig = { writes: RouteWriteDeclaration };

/** Route `config` declarations for who writes to a route. */
export class RouteWrites {
  /** A route a signed-in browser calls: only Dash's exact web origins may write. */
  static browser(props?: {
    exceptPaths?: readonly string[];
  }): RouteWriteConfig {
    return { writes: { kind: 'browser', exceptPaths: props?.exceptPaths } };
  }

  /** A route called with an API key or a signature, which a browser never calls. */
  static machine(reason: string): RouteWriteConfig {
    return { writes: { kind: 'machine', reason } };
  }
}
