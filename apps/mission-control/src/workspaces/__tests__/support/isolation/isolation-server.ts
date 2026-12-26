import { DBOS } from '@dbos-inc/dbos-sdk';
import pg from 'pg';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { DrizzleAuthStore } from '#src/auth/repositories/auth-store/auth-store.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { AuthModule } from '#src/auth/module.ts';
import { StoredDeviceRegistry } from '#src/auth/services/device-registry/device-registry.ts';
import { deviceBearerPattern } from '#src/auth/services/identity/identity.ts';
import { MigratedTestDatabase } from '#src/platform/__tests__/support/migrated-test-database.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { AppConfig } from '#src/platform/definitions/config/app-config.ts';
import { BrowserOrigin } from '#src/platform/exposures/http/__tests__/support/browser-origin.ts';
import { MissionControlHttpModules } from '#src/platform/exposures/http/__tests__/support/mission-control-http-modules.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { FakedOutsideServices } from '#src/workspaces/__tests__/support/isolation/faked-outside-services.ts';
import { IsolationEnvironment } from '#src/workspaces/__tests__/support/isolation/isolation-environment.ts';

const skipOverride = Symbol.for('skip-override');

const authEndpointSchema = z.object({
  path: z.string(),
  options: z.object({
    method: z.union([z.string(), z.array(z.string())]),
  }),
});

const isolationServerPropsSchema = z.object({
  database: z.custom<PostgresDatabase>(),
  modules: z.custom<MissionControlHttpModules>(),
  app: z.custom<ZodFastifyInstance>(),
  outside: z.instanceof(FakedOutsideServices),
  auth: z.custom<AuthModule['identity']['auth']>(),
  routes: z.array(z.string()),
});

/** Mission Control as `main.ts` builds it, over a real database of its own, serving requests and running its workflows, with every outside service faked. */
export class IsolationServer {
  readonly database: PostgresDatabase;
  readonly modules: MissionControlHttpModules;
  readonly app: ZodFastifyInstance;
  readonly outside: FakedOutsideServices;
  /** Every route Fastify registered, as `METHOD /path`. */
  readonly routes: readonly string[];

  readonly auth: AuthModule['identity']['auth'];

  private constructor(props: z.input<typeof isolationServerPropsSchema>) {
    const parsed = isolationServerPropsSchema.parse(props);
    this.database = parsed.database;
    this.modules = parsed.modules;
    this.app = parsed.app;
    this.outside = parsed.outside;
    this.routes = parsed.routes;
    this.auth = parsed.auth;
  }

  /** The name of the cookie a browser's session travels in. */
  async cookieName(): Promise<string> {
    const context = await this.auth.$context;
    return context.authCookies.sessionToken.name;
  }

  /** Every endpoint Better Auth answers over HTTP, as `METHOD /api/auth/path`. They reach Fastify as one catch-all. */
  authEndpoints(): string[] {
    const served = Object.values(this.auth.api).flatMap((candidate) => {
      const endpoint = authEndpointSchema.safeParse(
        Object.assign({}, candidate),
      );
      if (!endpoint.success) {
        return [];
      }
      const { path, options } = endpoint.data;
      return [options.method]
        .flat()
        .map((method) => `${method} /api/auth${path}`);
    });
    return [...new Set(served)];
  }

  async stop(): Promise<void> {
    await this.app.close();
    await this.modules.workflows.shutdown();
    await this.database.close();
    this.outside.uninstall();
  }

  static async start(props: {
    serverUrl: string;
    name: string;
  }): Promise<IsolationServer> {
    await IsolationServer.drop(props);
    const database = await MigratedTestDatabase.open(props);
    const url = new URL(props.serverUrl);
    url.pathname = `/${props.name}`;

    const outside = new FakedOutsideServices();
    outside.install();
    const environment = IsolationEnvironment.on({
      databaseUrl: url.toString(),
    });
    const authModule = IsolationServer.auth({
      database,
      config: new AppConfig(environment),
    });
    const modules = new MissionControlHttpModules({
      environment,
      database,
      auth: authModule,
    });

    const routes: string[] = [];
    const app = await new HttpServer({
      config: {
        corsOrigins: modules.config.corsOrigins,
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        { plugin: IsolationServer.recorder(routes) },
        BrowserOrigin.stamping(modules.config.webOrigin),
        ...modules.modules(),
      ],
      carriesNativeCredential: (authorization) =>
        deviceBearerPattern.test(authorization),
    }).build();
    await app.ready();

    for (const module of modules.workflowModules()) {
      module.registerWorkflows();
    }
    await modules.workflows.launch();
    for (const module of modules.workflowModules()) {
      await module.activate();
    }
    await IsolationServer.pauseSchedules();

    return new IsolationServer({
      database,
      modules,
      app,
      outside,
      routes,
      auth: authModule.identity.auth,
    });
  }

  /** A scheduled job writes on the clock rather than on a request, which the rows compared would show. */
  private static async pauseSchedules(): Promise<void> {
    for (const { scheduleName } of await DBOS.listSchedules()) {
      await DBOS.pauseSchedule(scheduleName);
    }
  }

  private static auth(props: {
    database: PostgresDatabase;
    config: AppConfig;
  }): AuthModule {
    const { database, config } = props;
    return new AuthModule({
      store: new DrizzleAuthStore({ database }),
      servicePrincipalRepository: new DrizzleServicePrincipalRepository({
        database,
      }),
      secret: config.authSecret,
      baseUrl: config.authBaseUrl,
      webOrigin: config.webOrigin,
      trustedOrigins: config.corsOrigins,
      secureCookies: config.secureCookies,
      apiKeyPrefix: config.apiKeyPrefix,
      deviceRegistry: StoredDeviceRegistry.on({ database }),
    });
  }

  /** A plugin that skips Fastify's encapsulation, so its hook sees the routes of every module registered after it. */
  private static recorder(routes: string[]): FastifyPluginAsyncZod {
    const plugin: FastifyPluginAsyncZod = async (app) => {
      app.addHook('onRoute', (route) => {
        for (const method of [route.method].flat()) {
          if (method !== 'HEAD' && method !== 'OPTIONS') {
            routes.push(`${method} ${route.url}`);
          }
        }
      });
    };
    // SAFETY: Fastify keys an unencapsulated plugin on this symbol, which is how the hook reaches the modules' scopes.
    Object.assign(plugin, { [skipOverride]: true });
    return plugin;
  }

  private static async drop(props: {
    serverUrl: string;
    name: string;
  }): Promise<void> {
    const server = new pg.Client({ connectionString: props.serverUrl });
    await server.connect();
    try {
      await server.query(
        `drop database if exists "${props.name}" with (force)`,
      );
    } finally {
      await server.end();
    }
  }
}
