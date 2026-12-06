import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  ServingFixtures,
  ServingHarness,
} from '#src/serving/__tests__/support/serving-harness.ts';

let app: FastifyInstance;

beforeEach(async () => {
  app = await ServingHarness.app();
});

afterEach(async () => {
  await app.close();
});

describe('GET /t/:sha256.png', () => {
  it('serves the thumbnail’s bytes as a PNG that never changes and that Dash may embed', async () => {
    const response = await app.inject({
      url: `/t/${ServingFixtures.THUMBNAIL_SHA}.png`,
    });

    expect(response.statusCode).toBe(200);
    expect(new Uint8Array(response.rawPayload)).toEqual(ServingFixtures.PNG);
    expect(response.headers).toMatchObject({
      'content-type': 'image/png',
      'cache-control': 'public, max-age=31536000, immutable',
      'cross-origin-resource-policy': 'cross-origin',
    });
  });

  it.each([
    ['a hash with no thumbnail', `/t/${'e'.repeat(64)}.png`],
    ['a name that is not a hash', '/t/logo.png'],
    ['a hash without the extension', `/t/${ServingFixtures.THUMBNAIL_SHA}`],
    ['a path that climbs out', '/t/..%2Fowner%2Fpng'],
  ])('answers 404 for %s', async (_name, url) => {
    const response = await app.inject({ url });

    expect(response.statusCode).toBe(404);
  });
});
