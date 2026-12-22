import { afterEach, describe, expect, it } from 'vitest';

import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';

const webOrigin = 'https://dash.doublel.studio';

/** A server whose write routes are declared `browser`, so `HttpServer` attaches the guard to them. */
class GuardedServer {
  static readonly NATIVE_BEARER_PATTERN = /^Bearer\s+native_\S+\s*$/iu;

  static async start(): Promise<ZodFastifyInstance> {
    const app = await new HttpServer({
      config: {
        corsOrigins: [webOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        {
          plugin: async (scope) => {
            const config = RouteWrites.browser();
            scope.put('/things/:id', { config }, () => ({ ok: true }));
            scope.delete('/things/:id', { config }, () => ({ ok: true }));
            scope.route({
              method: ['GET', 'POST'],
              url: '/shared',
              config,
              handler: () => ({ ok: true }),
            });
            GuardedServer.registerUpload(scope);
            scope.post('/api/auth/thing', { config }, () => ({ ok: true }));
            scope.post(
              '/open/:id',
              {
                config: RouteWrites.browser({ exceptPaths: ['/open/device'] }),
              },
              () => ({ ok: true }),
            );
          },
        },
      ],
      carriesNativeCredential: (authorization) =>
        GuardedServer.NATIVE_BEARER_PATTERN.test(authorization),
    }).build();
    await app.ready();
    return app;
  }

  /** A route that takes a raw body, whose only body parser keeps the bytes. */
  private static registerUpload(scope: ZodFastifyInstance): void {
    void scope.register(async (raw) => {
      raw.removeAllContentTypeParsers();
      raw.addContentTypeParser(
        '*',
        { parseAs: 'buffer' },
        (_request, body, done) => {
          done(null, body);
        },
      );
      raw.put(
        '/upload/:id',
        { config: RouteWrites.browser({ rawBody: true }) },
        () => ({ ok: true }),
      );
    });
  }
}

describe('BrowserWriteGuard on a browser route', () => {
  let app: ZodFastifyInstance;

  afterEach(async () => {
    await app.close();
  });

  it('accepts the exact origin', async () => {
    app = await GuardedServer.start();

    const response = await app.inject({
      method: 'PUT',
      url: '/things/1',
      headers: { origin: webOrigin },
      payload: { ok: true },
    });

    expect(response.statusCode).toBe(200);
  });

  it('lets a bodyless DELETE from the exact origin through', async () => {
    app = await GuardedServer.start();

    const response = await app.inject({
      method: 'DELETE',
      url: '/things/1',
      headers: { origin: webOrigin },
    });

    expect(response.statusCode).toBe(200);
  });

  it.each([
    ['a missing origin', undefined],
    ['the artifact origin', 'https://artifacts.doublel.studio'],
    ['a look-alike with a suffix', 'https://dash.doublel.studio.evil.example'],
    ['a look-alike with a prefix', 'https://evildash.doublel.studio'],
    ['the same host over http', 'http://dash.doublel.studio'],
    ['the same host on another port', 'https://dash.doublel.studio:8443'],
    ['an origin with a trailing slash', 'https://dash.doublel.studio/'],
  ])('refuses %s with 403', async (_name, origin) => {
    app = await GuardedServer.start();

    const response = await app.inject({
      method: 'PUT',
      url: '/things/1',
      headers: origin === undefined ? {} : { origin },
      payload: { ok: true },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: 'ORIGIN_NOT_TRUSTED' });
  });

  it('refuses a bodyless DELETE with no origin', async () => {
    app = await GuardedServer.start();

    const response = await app.inject({ method: 'DELETE', url: '/things/1' });

    expect(response.statusCode).toBe(403);
  });
});

describe('BrowserWriteGuard on a route that takes a raw body', () => {
  let app: ZodFastifyInstance;

  afterEach(async () => {
    await app.close();
  });

  it('lets a route that takes a raw body have a body that is not JSON from the exact origin, and refuses it from another', async () => {
    app = await GuardedServer.start();

    const trusted = await app.inject({
      method: 'PUT',
      url: '/upload/1',
      headers: { origin: webOrigin, 'content-type': 'image/png' },
      payload: Buffer.from([1, 2, 3]),
    });
    const foreign = await app.inject({
      method: 'PUT',
      url: '/upload/1',
      headers: { origin: 'https://evil.example', 'content-type': 'image/png' },
      payload: Buffer.from([1, 2, 3]),
    });

    expect(trusted.statusCode).toBe(200);
    expect(foreign.statusCode).toBe(403);
  });
});

describe('BrowserWriteGuard on a native bearer', () => {
  let app: ZodFastifyInstance;

  afterEach(async () => {
    await app.close();
  });

  it.each([
    ['no origin', {}],
    ['an untrusted origin', { origin: 'https://evil.example' }],
    ['a mixed-case scheme', { authorization: 'bEaReR   native_x  ' }],
  ])('lets a write through with %s', async (_name, extra) => {
    app = await GuardedServer.start();

    const response = await app.inject({
      method: 'PUT',
      url: '/things/1',
      headers: { authorization: 'Bearer native_x', ...extra },
      payload: { ok: true },
    });

    expect(response.statusCode).toBe(200);
  });

  it('still refuses a body that is not JSON with 415', async () => {
    app = await GuardedServer.start();

    const response = await app.inject({
      method: 'PUT',
      url: '/things/1',
      headers: {
        authorization: 'Bearer native_x',
        'content-type': 'text/plain',
      },
      payload: 'ok',
    });

    expect(response.statusCode).toBe(415);
  });
});

describe('BrowserWriteGuard on a native bearer refused', () => {
  let app: ZodFastifyInstance;

  afterEach(async () => {
    await app.close();
  });

  it('does not exempt paths under /api/auth/', async () => {
    app = await GuardedServer.start();

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/thing?x=1',
      headers: { authorization: 'Bearer native_x' },
      payload: { ok: true },
    });

    expect(response.statusCode).toBe(403);
  });

  it('does not exempt a percent-encoded path under /api/auth/', async () => {
    app = await GuardedServer.start();

    const response = await app.inject({
      method: 'POST',
      url: '/api/%61uth/thing',
      headers: { authorization: 'Bearer native_x' },
      payload: { ok: true },
    });

    expect(response.statusCode).toBe(403);
  });

  it.each([
    ['a bearer of another kind', 'Bearer dash_live_x'],
    ['another prefix', 'Bearer dash_dev_x'],
    ['Basic credentials', 'Basic bmF0aXZlX3g6eA=='],
    ['a bare prefix', 'Bearer native_'],
    ['a token with a space', 'Bearer native_x y'],
    ['a prefix in the middle', 'Bearer xnative_x'],
  ])('refuses %s with no origin', async (_name, authorization) => {
    app = await GuardedServer.start();

    const response = await app.inject({
      method: 'PUT',
      url: '/things/1',
      headers: { authorization },
      payload: { ok: true },
    });

    expect(response.statusCode).toBe(403);
  });
});

describe('BrowserWriteGuard on a request it does not check the origin of', () => {
  let app: ZodFastifyInstance;

  afterEach(async () => {
    await app.close();
  });

  it('refuses a body that is not JSON with 415', async () => {
    app = await GuardedServer.start();

    const response = await app.inject({
      method: 'PUT',
      url: '/things/1',
      headers: { origin: webOrigin, 'content-type': 'text/plain' },
      payload: 'ok',
    });

    expect(response.statusCode).toBe(415);
  });

  it('lets a read through a route that also writes', async () => {
    app = await GuardedServer.start();

    const read = await app.inject({ url: '/shared' });
    const write = await app.inject({ method: 'POST', url: '/shared' });

    expect(read.statusCode).toBe(200);
    expect(write.statusCode).toBe(403);
  });

  it('lets an excepted path through without an origin, and no other', async () => {
    app = await GuardedServer.start();

    const excepted = await app.inject({
      method: 'POST',
      url: '/open/device?x=1',
      payload: { ok: true },
    });
    const other = await app.inject({
      method: 'POST',
      url: '/open/other',
      payload: { ok: true },
    });

    expect(excepted.statusCode).toBe(200);
    expect(other.statusCode).toBe(403);
  });
});
