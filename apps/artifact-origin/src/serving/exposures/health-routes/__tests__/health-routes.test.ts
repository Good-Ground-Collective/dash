import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ServingHarness } from '#src/serving/__tests__/support/serving-harness.ts';

let app: FastifyInstance;

beforeEach(async () => {
  app = await ServingHarness.app();
});

afterEach(async () => {
  await app.close();
});

describe('GET /healthz', () => {
  it('answers for the proxy with the build it runs', async () => {
    const response = await app.inject({ url: '/healthz' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      status: 'ok',
      version: 'v1.2.3',
      commit: 'abc123',
    });
  });
});
