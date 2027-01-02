import cors from '@fastify/cors';
import Fastify, { type FastifyRequest } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { z } from 'zod';

import type {
  HttpModule,
  ZodFastifyInstance,
} from '#src/platform/contracts/http-module.ts';
import { routeWritesSchema } from '#src/platform/contracts/route-writes.ts';
import {
  environmentSchema,
  logLevelSchema,
} from '#src/platform/definitions/config/app-config.ts';
import { webOriginSchema } from '#src/platform/definitions/config/web-address-schemas.ts';
import { UndeclaredWriteRouteError } from '#src/platform/errors.ts';
import {
  BrowserWriteGuard,
  writeMethods,
} from '#src/platform/exposures/http/browser-write-guard.ts';

export const httpServerConfigSchema = z.object({
  corsOrigins: z.array(webOriginSchema).readonly(),
  environment: environmentSchema,
  logLevel: logLevelSchema,
});

export type HttpServerConfig = z.input<typeof httpServerConfigSchema>;

/** Whether an `Authorization` header carries a native-client credential that its route verifies itself. */
export type NativeCredentialTest = (authorization: string) => boolean;

/** What a request log line says about the request. */
type LoggedRequest = {
  method: string;
  url: string;
  host: string;
  remoteAddress: string;
  remotePort: number;
};

/** Builds the Fastify app: pino logging, Zod schemas, the CORS allowlist (which lets the web app read `Retry-After`), the exact-origin guard on every browser write route, and one scope per module. A write route that doesn't declare `config.writes` stops the app from starting. */
export class HttpServer {
  private readonly props: {
    config: z.output<typeof httpServerConfigSchema>;
    modules: readonly HttpModule[];
    carriesNativeCredential: NativeCredentialTest | undefined;
  };

  constructor(props: {
    config: HttpServerConfig;
    modules: readonly HttpModule[];
    /** Lets a write carrying a credential it accepts skip the Origin check, outside `/api/auth/`. Without it, every browser write needs a trusted Origin. */
    carriesNativeCredential?: NativeCredentialTest | undefined;
  }) {
    this.props = {
      config: httpServerConfigSchema.parse(props.config),
      modules: props.modules,
      carriesNativeCredential: props.carriesNativeCredential,
    };
  }

  async build(): Promise<ZodFastifyInstance> {
    const { environment, logLevel } = this.props.config;
    const serializers = { req: this.loggedRequest };
    const app = Fastify({
      logger:
        environment === 'development'
          ? {
              level: logLevel,
              serializers,
              transport: { target: 'pino-pretty' },
            }
          : { level: logLevel, serializers },
    }).withTypeProvider<ZodTypeProvider>();

    app.setValidatorCompiler(validatorCompiler);
    app.setSerializerCompiler(serializerCompiler);
    this.guardWriteRoutes(app);

    await app.register(cors, {
      origin: [...this.props.config.corsOrigins],
      credentials: true,
      methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
      exposedHeaders: ['retry-after'],
    });

    for (const module of this.props.modules) {
      await app.register(module.plugin);
    }
    return app;
  }

  private guardWriteRoutes(app: ZodFastifyInstance): void {
    const guard = new BrowserWriteGuard({
      origins: this.props.config.corsOrigins,
      ...(this.props.carriesNativeCredential !== undefined && {
        carriesNativeCredential: this.props.carriesNativeCredential,
      }),
    });
    app.addHook('onRoute', (route) => {
      const methods = [route.method].flat();
      if (!methods.some((method) => writeMethods.has(method))) {
        return;
      }

      const declared = routeWritesSchema.safeParse(route.config?.writes);
      if (!declared.success) {
        throw new UndeclaredWriteRouteError({
          method: methods.join('|'),
          url: route.url,
          problem: z.prettifyError(declared.error),
        });
      }
      if (declared.data.kind === 'browser') {
        route.onRequest = [
          guard.hook({
            exceptPaths: declared.data.exceptPaths ?? [],
            rawBody: declared.data.rawBody ?? false,
          }),
          ...[route.onRequest ?? []].flat(),
        ];
      }
    });
  }

  /** Logs the path without its query string, which can carry one-time credentials such as a passkey enrolment's `context`. */
  private readonly loggedRequest = (
    request: FastifyRequest,
  ): LoggedRequest => ({
    method: request.method,
    url: request.url.split('?', 1)[0] ?? '',
    host: request.host,
    remoteAddress: request.ip,
    remotePort: request.socket.remotePort ?? 0,
  });
}
