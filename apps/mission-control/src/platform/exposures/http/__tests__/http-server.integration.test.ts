import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { deviceBearerPattern } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import {
  type RouteWriteDeclaration,
  routeWritesSchema,
} from '#src/platform/contracts/route-writes.ts';
import { writeMethods } from '#src/platform/exposures/http/browser-write-guard.ts';
import { MissionControlHttpModules } from '#src/platform/exposures/http/__tests__/support/mission-control-http-modules.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';

type WriteRoute = {
  methods: readonly string[];
  url: string;
  writes: RouteWriteDeclaration | undefined;
};

/** The part of an error response the sweep reads: its machine-readable code. */
const errorBodySchema = z.object({ code: z.string().optional() });

const skipOverride = Symbol.for('skip-override');

/** Routes listed apart from the test that names their kinds. */
const listedWrites = {
  'PUT /objectives/mappings/:mappingId/stages/:stage': 'browser',
  'PUT /objectives/mappings/:mappingId/priority': 'browser',
  'PUT /objectives/mappings/:mappingId/priority/:priority': 'browser',
  'PUT /objectives/mappings/:mappingId/due-date': 'browser',
  'POST /integrations/jira/app/events': 'machine',
  'POST /integrations/jira/app/token': 'machine',
  'POST /integrations/jira/app/uninstall': 'machine',
  'POST /oauth/flight-rules/atlassian/token': 'machine',
  'POST /oauth/flight-rules/atlassian/refresh': 'machine',
} as const;

const agentAccessWrites = {
  'PUT /api/jira/agent-access/:site/app': 'browser',
  'DELETE /api/jira/agent-access/:site/app': 'browser',
  'PUT /api/jira/agent-access/:site/service-account': 'browser',
  'DELETE /api/jira/agent-access/:site/service-account': 'browser',
  'POST /api/jira/agent-access/:site/service-account/check': 'browser',
} as const;

/** Serves every module `main.ts` does and records each write route as Fastify registers it. */
class ServedInventory {
  readonly routes: WriteRoute[] = [];
  private app: ZodFastifyInstance | undefined;

  async serve(
    props: { withoutValidation?: boolean } = {},
  ): Promise<ZodFastifyInstance> {
    const modules = new MissionControlHttpModules();
    this.app = await new HttpServer({
      config: {
        corsOrigins: modules.config.corsOrigins,
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        { plugin: this.recorder(props.withoutValidation === true) },
        ...modules.modules(),
      ],
      carriesNativeCredential: (authorization) =>
        deviceBearerPattern.test(authorization),
    }).build();
    await this.app.ready();
    return this.app;
  }

  async stop(): Promise<void> {
    await this.app?.close();
  }

  named(): Map<string, RouteWriteDeclaration | undefined> {
    return new Map(
      this.routes.map((route) => [
        `${route.methods.join('|')} ${route.url}`,
        route.writes,
      ]),
    );
  }

  ofKind(kind: RouteWriteDeclaration['kind']): WriteRoute[] {
    return this.routes.filter((route) => route.writes?.kind === kind);
  }

  /** A plugin that skips Fastify's encapsulation, so its hook sees the routes of every module registered after it. With `withoutValidation` it also drops each route's schema, so a request with no valid body or params still reaches the handler. */
  private recorder(withoutValidation: boolean): FastifyPluginAsyncZod {
    const plugin: FastifyPluginAsyncZod = async (app) => {
      app.addHook('onRoute', (route) => {
        if (withoutValidation) {
          delete route.schema;
        }
        const methods = [route.method].flat();
        if (methods.some((method) => writeMethods.has(method))) {
          this.routes.push({
            methods,
            url: route.url,
            writes: route.config?.writes,
          });
        }
      });
    };
    Object.assign(plugin, { [skipOverride]: true });
    return plugin;
  }
}

describe('the write routes main.ts serves', () => {
  const inventory = new ServedInventory();

  afterEach(async () => {
    await inventory.stop();
    inventory.routes.length = 0;
  });

  it('each declare whether a browser or a machine calls them', async () => {
    await inventory.serve();

    expect(inventory.routes).not.toHaveLength(0);
    for (const [name, writes] of inventory.named()) {
      expect(routeWritesSchema.safeParse(writes).success, name).toBe(true);
    }
  });

  it('give every machine route a reason', async () => {
    await inventory.serve();

    const machine = inventory.ofKind('machine');

    expect(machine).not.toHaveLength(0);
    for (const route of machine) {
      expect(route.writes).toMatchObject({
        reason: expect.stringMatching(/\S/u),
      });
    }
  });

  it('call the routes a key or a signature serves machine routes, and the rest browser routes', async () => {
    await inventory.serve();

    const kinds = new Map(
      [...inventory.named()].map(([name, writes]) => [name, writes?.kind]),
    );

    expect(Object.fromEntries(kinds)).toMatchObject({
      'POST /api/agents/:reporterName/heartbeats': 'machine',
      'POST /api/agents/:reporterName/heartbeats/batch': 'machine',
      'POST /api/agents/otlp/v1/metrics': 'machine',
      'POST /api/benches/:benchId/info': 'machine',
      'POST /api/benches/:benchId/commands/results': 'machine',
      'POST /api/benches/:benchId/tasks/:taskId/claim': 'machine',
      'POST /api/benches/:benchId/tasks/:taskId/lease': 'machine',
      'POST /api/benches/:benchId/tasks/:taskId/updates': 'machine',
      'POST /api/benches/:benchId/tasks/:taskId/result': 'machine',
      'POST /api/benches/:benchId/tasks/:taskId/run-credentials': 'machine',
      'POST /api/agents/:reporterName/mailbox': 'machine',
      'POST /api/agents/:reporterName/mailbox/answers/ack': 'machine',
      'PUT /api/agents/:reporterName/presence': 'machine',
      'POST /integrations/github/webhooks': 'machine',
      'POST /integrations/jira/webhooks/:hookId': 'machine',
      'POST /api/jira/sites/:id/webhook': 'browser',
      'POST /api/jira/sites/:id/webhook/rotate': 'browser',
      'POST /api/needs-you/:id/answer': 'browser',
      'POST /api/people/me/time-zone': 'browser',
      'GET|POST|PATCH /api/auth/*': 'browser',
      'POST /api/tasks': 'browser',
      'POST /api/tasks/threads/:threadId/follow-ups': 'browser',
      'POST /api/tasks/threads/:threadId/answered': 'browser',
      'POST /api/tasks/:taskId/cancel': 'browser',
      'POST /api/tasks/:taskId/retry': 'browser',
      'PUT /api/tasks/settings': 'browser',
      ...listedWrites,
      ...agentAccessWrites,
    });
  });
});

describe('the browser write routes main.ts serves', () => {
  const inventory = new ServedInventory();

  afterEach(async () => {
    await inventory.stop();
    inventory.routes.length = 0;
  });

  it('refuse a write from the artifact origin', async () => {
    const app = await inventory.serve();

    const browser = inventory.ofKind('browser');
    expect(browser).not.toHaveLength(0);

    for (const route of browser) {
      const url = route.url.replaceAll(/:\w+|\*/gu, 'x');
      for (const method of (['POST', 'PUT', 'PATCH', 'DELETE'] as const).filter(
        (name) => route.methods.includes(name),
      )) {
        const response = await app.inject({
          method,
          url,
          headers: { origin: 'https://artifacts.doublel.studio' },
        });
        expect(response.statusCode, `${method} ${url}`).toBe(403);
      }
    }
  });

  it('refuse claiming a bench pairing code from the artifact origin', async () => {
    const app = await inventory.serve();

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/bench-pairing/claim',
      headers: { origin: 'https://artifacts.doublel.studio' },
      payload: { userCode: 'KXQF7HPM' },
    });

    expect(response.statusCode).toBe(403);
  });

  it('let the bench daemon call the device-flow endpoints without an origin, and nothing else under Better Auth', async () => {
    const app = await inventory.serve();

    const refused = [];
    for (const url of [
      '/api/auth/device/code',
      '/api/auth/bench-pairing/key',
      '/api/auth/sign-in/email',
    ]) {
      const response = await app.inject({ method: 'POST', url, payload: {} });
      refused.push(response.statusCode === 403);
    }

    expect(refused).toEqual([false, false, true]);
  });
});

describe('the browser write routes main.ts serves to a device bearer', () => {
  const inventory = new ServedInventory();

  afterEach(async () => {
    await inventory.stop();
    inventory.routes.length = 0;
  });

  it('answer 401 or 403 to a bogus device bearer with no origin, and only /api/auth/ routes, which are never exempt from the Origin check, may refuse it as ORIGIN_NOT_TRUSTED', async () => {
    const app = await inventory.serve({ withoutValidation: true });

    const unexpected: string[] = [];
    for (const route of inventory.ofKind('browser')) {
      const url = route.url.replaceAll(/:\w+|\*/gu, 'x');
      for (const method of (['POST', 'PUT', 'PATCH', 'DELETE'] as const).filter(
        (name) => route.methods.includes(name),
      )) {
        const response = await app.inject({
          method,
          url,
          headers: { authorization: 'Bearer dash_device_bogus' },
        });
        const refusedByOrigin =
          !url.startsWith('/api/auth/') &&
          errorBodySchema.parse(response.json()).code === 'ORIGIN_NOT_TRUSTED';
        if (![401, 403].includes(response.statusCode) || refusedByOrigin) {
          unexpected.push(`${method} ${url} ${response.statusCode}`);
        }
      }
    }

    expect(unexpected).toEqual([]);
  });
});
