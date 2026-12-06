import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  ServingFixtures,
  ServingHarness,
} from '#src/serving/__tests__/support/serving-harness.ts';

const expectedPolicy = [
  'sandbox allow-scripts',
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  `frame-ancestors ${ServingFixtures.WEB_ORIGIN}`,
].join('; ');

const requests = {
  '/healthz': ['/healthz'],
  '/v/:versionId/:variantKey': [
    `/v/${ServingFixtures.VERSION_ID}/a`,
    `/v/${ServingFixtures.VERSION_ID}/shot`,
    `/v/${ServingFixtures.VERSION_ID}/notes`,
    `/v/${ServingFixtures.VERSION_ID}/diagram`,
    `/v/${ServingFixtures.VERSION_ID}/missing`,
    '/v/not-a-uuid/a',
  ],
  '/t/:file': [
    `/t/${ServingFixtures.THUMBNAIL_SHA}.png`,
    `/t/${'e'.repeat(64)}.png`,
  ],
} satisfies Record<string, string[]>;

let app: FastifyInstance;
let routes: string[];

beforeEach(async () => {
  routes = [];
  app = Fastify({ logger: false });
  app.addHook('onRoute', (route) => {
    routes.push(route.url);
  });
  ServingHarness.module().register(app);
  await app.ready();
});

afterEach(async () => {
  await app.close();
});

describe('every route of the artifact origin', () => {
  it('has requests below, so a new route cannot skip the header tests', () => {
    const served = [...new Set(routes)].filter((url) => url !== '/*');

    expect(served.sort()).toEqual(Object.keys(requests).sort());
  });

  it.each(
    Object.values(requests)
      .flat()
      .map((url) => [url]),
  )(
    'answers %s with the sandbox CSP, no sniffing, no referrer and no cookie',
    async (url) => {
      const response = await app.inject({
        url,
        headers: { cookie: '__Host-session=secret' },
      });

      const policy = String(response.headers['content-security-policy']);
      const sandbox = policy
        .split(';')
        .map((directive) => directive.trim())
        .find((directive) => directive.startsWith('sandbox'));
      expect(policy).toBe(expectedPolicy);
      expect(sandbox?.split(' ').slice(1)).toEqual(['allow-scripts']);
      expect(policy).not.toContain('allow-same-origin');
      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['referrer-policy']).toBe('no-referrer');
      expect(response.headers['set-cookie']).toBeUndefined();
    },
  );

  it('answers a path no route serves with the same headers', async () => {
    const response = await app.inject({ url: '/nothing/here' });

    expect(response.statusCode).toBe(404);
    expect(response.headers['content-security-policy']).toBe(expectedPolicy);
  });

  it('sends Cross-Origin-Resource-Policy on thumbnails only', async () => {
    const thumbnail = await app.inject({
      url: `/t/${ServingFixtures.THUMBNAIL_SHA}.png`,
    });
    const frame = await app.inject({
      url: `/v/${ServingFixtures.VERSION_ID}/a`,
    });

    expect(thumbnail.headers['cross-origin-resource-policy']).toBe(
      'cross-origin',
    );
    expect(frame.headers['cross-origin-resource-policy']).toBeUndefined();
  });

  it('gives a request with a cookie the same page as one without', async () => {
    const url = `/v/${ServingFixtures.VERSION_ID}/a`;

    const withCookie = await app.inject({
      url,
      headers: { cookie: '__Host-session=secret' },
    });
    const without = await app.inject({ url });

    expect(withCookie.body).toBe(without.body);
  });
});
