import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { afterEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import { UndeclaredWriteRouteError } from '#src/platform/errors.ts';
import { CapturedLog } from '#src/platform/exposures/http/__tests__/support/captured-log.ts';
import { ImportedModules } from '#src/platform/exposures/http/__tests__/support/imported-modules.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';

describe('HttpServer', () => {
  let app: ZodFastifyInstance | undefined;

  afterEach(async () => {
    await app?.close();
  });

  it('allows credentialed requests from allowlisted origins only', async () => {
    app = await new HttpServer({
      config: {
        corsOrigins: ['https://dash.doublel.studio'],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        {
          plugin: async (scope) => {
            scope.get('/ping', () => ({ ok: true }));
          },
        },
      ],
    }).build();

    const allowed = await app.inject({
      url: '/ping',
      headers: { origin: 'https://dash.doublel.studio' },
    });
    const refused = await app.inject({
      url: '/ping',
      headers: { origin: 'https://evil.example' },
    });

    expect(allowed.headers['access-control-allow-origin']).toBe(
      'https://dash.doublel.studio',
    );
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');
    expect(allowed.headers['access-control-expose-headers']).toBe(
      'retry-after',
    );
    expect(refused.headers['access-control-allow-origin']).toBeUndefined();
  });

  it.each(['not a url', 'http://localhost:5173/'])(
    'rejects %j as a CORS origin',
    (origin) => {
      expect(
        () =>
          new HttpServer({
            config: {
              corsOrigins: [origin],
              environment: 'test',
              logLevel: 'silent',
            },
            modules: [],
          }),
      ).toThrow(ZodError);
    },
  );
});

describe('HttpServer request logs', () => {
  let app: ZodFastifyInstance | undefined;

  afterEach(async () => {
    await app?.close();
  });

  it('logs request paths without their query strings', async () => {
    app = await new HttpServer({
      config: { corsOrigins: [], environment: 'test', logLevel: 'info' },
      modules: [
        {
          plugin: async (scope) => {
            scope.get('/api/auth/passkey/generate-register-options', () => ({
              ok: true,
            }));
          },
        },
      ],
    }).build();
    const log = new CapturedLog();
    log.attach(app);

    const response = await app.inject({
      url: '/api/auth/passkey/generate-register-options?context=recovery-enrolment%3Asecret123',
    });
    const text = log.lines.join('');

    expect(response.statusCode).toBe(200);
    expect(text).toContain('incoming request');
    expect(text).toContain(
      '"url":"/api/auth/passkey/generate-register-options"',
    );
    expect(text).not.toContain('secret123');
    expect(text).not.toContain('recovery-enrolment');
    expect(text).not.toContain('context=');
  });
});

describe('HttpServer CORS preflight', () => {
  let app: ZodFastifyInstance | undefined;

  afterEach(async () => {
    await app?.close();
  });

  it.each(['PUT', 'PATCH', 'DELETE'])(
    'allows %s from an allowlisted origin in a preflight',
    async (method) => {
      app = await new HttpServer({
        config: {
          corsOrigins: ['https://dash.doublel.studio'],
          environment: 'test',
          logLevel: 'silent',
        },
        modules: [],
      }).build();

      const preflight = await app.inject({
        method: 'OPTIONS',
        url: '/anything',
        headers: {
          origin: 'https://dash.doublel.studio',
          'access-control-request-method': method,
        },
      });

      expect(preflight.statusCode).toBe(204);
      expect(preflight.headers['access-control-allow-methods']).toContain(
        method,
      );
    },
  );
});

describe('HttpServer CORS preflight for a device bearer', () => {
  it('grants nothing to an untrusted origin asking for authorization', async () => {
    const app = await new HttpServer({
      config: {
        corsOrigins: ['https://dash.doublel.studio'],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [],
    }).build();

    const preflight = await app.inject({
      method: 'OPTIONS',
      url: '/anything',
      headers: {
        origin: 'https://evil.example',
        'access-control-request-method': 'PUT',
        'access-control-request-headers': 'authorization',
      },
    });
    await app.close();

    expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
  });
});

/** Starts a server with one module, as the write route declarations see it. */
class WriteRoutesServer {
  static async start(
    plugin: FastifyPluginAsyncZod,
  ): Promise<ZodFastifyInstance> {
    const app = await new HttpServer({
      config: {
        corsOrigins: ['https://dash.doublel.studio'],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [{ plugin }],
    }).build();
    await app.ready();
    return app;
  }
}

describe('HttpServer write route declarations', () => {
  let app: ZodFastifyInstance | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it.each(['post', 'put', 'patch', 'delete'] as const)(
    'refuses to start with a %s route that declares neither kind',
    async (method) => {
      const starting = WriteRoutesServer.start(async (scope) => {
        scope[method]('/things/:id', () => ({ ok: true }));
      });

      await expect(starting).rejects.toThrow(UndeclaredWriteRouteError);
      await expect(starting).rejects.toThrow(
        `${method.toUpperCase()} /things/:id`,
      );
    },
  );

  it('names every method of a route that serves several', async () => {
    const starting = WriteRoutesServer.start(async (scope) => {
      scope.route({
        method: ['GET', 'POST'],
        url: '/mixed',
        handler: () => ({ ok: true }),
      });
    });

    await expect(starting).rejects.toThrow('GET|POST /mixed');
  });

  it.each([
    ['an unknown kind', { kind: 'either' }],
    ['a machine kind without a reason', { kind: 'machine' }],
    ['a machine reason on several lines', { kind: 'machine', reason: 'a\nb' }],
  ])('refuses %s', async (_name, writes) => {
    const starting = WriteRoutesServer.start(async (scope) => {
      scope.post(
        '/things',
        // SAFETY: the test declares a kind the type forbids, to see registration refuse it.
        { config: { writes } as never },
        () => ({ ok: true }),
      );
    });

    await expect(starting).rejects.toThrow('POST /things');
  });
});

describe('HttpServer routes that need no origin', () => {
  let app: ZodFastifyInstance | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('asks a read route for no declaration', async () => {
    app = await WriteRoutesServer.start(async (scope) => {
      scope.get('/things', () => ({ ok: true }));
    });

    const response = await app.inject({ url: '/things' });

    expect(response.statusCode).toBe(200);
  });

  it('attaches nothing to a machine route', async () => {
    app = await WriteRoutesServer.start(async (scope) => {
      scope.post(
        '/hook',
        { config: RouteWrites.machine('A forwarder calls it with a key.') },
        () => ({ ok: true }),
      );
    });

    const response = await app.inject({ method: 'POST', url: '/hook' });

    expect(response.statusCode).toBe(200);
  });
});

/** Modules `main.ts` builds that the inventory does not name: `PlatformModule` serves no HTTP surface of its own, and the inventory's `ServiceAccountHarness` stands in for `AuthModule` over Better Auth's memory adapter. */
const notBuiltByInventory: ReadonlySet<string> = new Set([
  'PlatformModule',
  'AuthModule',
]);

describe('the route inventory behind the write sweeps', () => {
  it('builds every module main.ts builds', () => {
    const served = ImportedModules.of(
      new URL('../../../../main.ts', import.meta.url),
    );
    const inventoried = new Set([
      ...ImportedModules.of(
        new URL('../../../../mission-control-modules.ts', import.meta.url),
      ),
      ...ImportedModules.of(
        new URL('./support/mission-control-http-modules.ts', import.meta.url),
      ),
      ...ImportedModules.of(
        new URL('./support/mission-control-http-sources.ts', import.meta.url),
      ),
      ...ImportedModules.of(
        new URL('./support/attention-http-modules.ts', import.meta.url),
      ),
      ...ImportedModules.of(
        new URL('./support/connected-http-modules.ts', import.meta.url),
      ),
    ]);

    const missing = [...served].filter(
      (name) => !inventoried.has(name) && !notBuiltByInventory.has(name),
    );

    expect(
      missing,
      `main.ts builds modules that neither MissionControlModules nor MissionControlHttpModules does: ${missing.join(', ')}`,
    ).toEqual([]);
  });
});

describe('HttpServer unserved addresses', () => {
  it.each(['/missing', '/handed-on'])(
    'logs and answers %s without its query string',
    async (path) => {
      const app = await new HttpServer({
        config: { corsOrigins: [], environment: 'test', logLevel: 'trace' },
        modules: [
          {
            plugin: async (scope) => {
              scope.get('/handed-on', (_, reply) => void reply.callNotFound());
            },
          },
        ],
      }).build();
      const log = new CapturedLog();
      log.attach(app);

      const response = await app.inject({ url: `${path}?code=one-time` });
      await app.close();

      expect(response.json()).toMatchObject({
        message: `Route GET:${path} not found`,
        statusCode: 404,
      });
      expect(log.text()).toContain(`Route GET:${path} not found`);
      expect(log.text()).not.toContain('one-time');
    },
  );
});
