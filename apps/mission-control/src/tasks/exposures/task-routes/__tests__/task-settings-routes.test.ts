import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';

const unreadyReason = "This bench's daemon does not run tasks yet";

let harness: TasksHarness;
let deskId: string;
beforeEach(async () => {
  harness = await TasksHarness.start();
  deskId = await harness.pairBench({ benchId: 'desk' });
});
afterEach(async () => {
  await harness.stop();
});

describe('/api/tasks/settings', () => {
  it('reads, sets and clears the default bench', async () => {
    const empty = await harness.request({
      method: 'GET',
      url: '/api/tasks/settings',
    });
    const set = await harness.request({
      method: 'PUT',
      url: '/api/tasks/settings',
      payload: { defaultBenchId: deskId },
    });
    const cleared = await harness.request({
      method: 'PUT',
      url: '/api/tasks/settings',
      payload: { defaultBenchId: null },
    });

    expect(empty.body).toEqual({ defaultBenchId: null });
    expect(set.body).toEqual({ defaultBenchId: deskId });
    expect(cleared.body).toEqual({ defaultBenchId: null });
  });

  it("answers 404 for a bench that is not the caller's", async () => {
    const graceBench = await harness.pairBench({
      benchId: 'grace-desk',
      cookie: harness.otherCookie,
    });

    const refused = await harness.request({
      method: 'PUT',
      url: '/api/tasks/settings',
      payload: { defaultBenchId: graceBench },
    });

    expect(refused.statusCode).toBe(404);
  });
});

describe('GET /api/tasks/benches', () => {
  it("lists only the caller's benches with presence, permission and readiness", async () => {
    const bare = await harness.pairBench({ benchId: 'bare', tasks: false });
    await harness.pairBench({
      benchId: 'grace-desk',
      cookie: harness.otherCookie,
    });
    await harness.report({
      benchPrincipalId: deskId,
      payload: { tasks: { ready: false, reason: 'Node is missing' } },
    });

    const answer = await harness.request({
      method: 'GET',
      url: '/api/tasks/benches',
    });

    expect(answer.body).toEqual({
      benches: expect.arrayContaining([
        {
          benchId: deskId,
          name: 'desk',
          online: true,
          allowed: true,
          ready: false,
          reason: 'Node is missing',
        },
        {
          benchId: bare,
          name: 'bare',
          online: false,
          allowed: false,
          ready: false,
          reason: unreadyReason,
        },
      ]),
    });
    expect(answer.body).toMatchObject({ benches: { length: 2 } });
  });
});

describe('GET /api/tasks/benches readiness', () => {
  it('reads a bench that reported without the tasks field as not ready', async () => {
    await harness.report({ benchPrincipalId: deskId });

    const answer = await harness.request({
      method: 'GET',
      url: '/api/tasks/benches',
    });

    expect(answer.body).toMatchObject({
      benches: [{ online: true, ready: false, reason: unreadyReason }],
    });
  });

  it('reads a ready bench with no reason', async () => {
    await harness.report({
      benchPrincipalId: deskId,
      payload: { tasks: { ready: true } },
    });

    const answer = await harness.request({
      method: 'GET',
      url: '/api/tasks/benches',
    });

    expect(answer.body).toMatchObject({
      benches: [{ ready: true, reason: null }],
    });
  });
});
