import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  agent,
  bench,
  otherBench,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { MissionStatusFixtures } from '#src/missions/__tests__/support/mission-status-fixtures.ts';
import { MissionsHarness } from '#src/missions/__tests__/support/missions-harness.ts';

let served: MissionsHarness;
let benchKey: string;

beforeEach(async () => {
  served = await MissionsHarness.start();
  benchKey = await served.keyFor(bench);
});

afterEach(async () => {
  await served.stop();
});

const message = MissionStatusFixtures.message;

const widgetsEpic = {
  repository: 'example/widgets',
  scopeKind: 'epic',
  scopeId: '662',
} as const;

describe('POST /api/agents/:reporterName/missions', () => {
  it('stores a valid report for the key’s owner and announces it to them', async () => {
    const report = message();

    const response = await served.report({
      reporterName: 'desk-bench',
      authorization: benchKey,
      body: report,
    });

    expect(response).toEqual({ statusCode: 200, body: { outcome: 'stored' } });
    expect(
      await served.statuses.find({
        ownerUserId: served.ownerId(),
        ...widgetsEpic,
      }),
    ).toMatchObject({ message: report, harness: 'claude-code' });
    expect(served.eventsOf('mission.updated')).toEqual([
      {
        type: 'mission.updated',
        audience: { kind: 'person', userId: served.ownerId() },
        data: { repository: 'example/widgets', kind: 'epic', id: '662' },
      },
    ]);
  });
});

describe('POST /api/agents/:reporterName/missions stale reports', () => {
  it('accepts an older report without changing the kept one or announcing it', async () => {
    const newer = message({ emittedAt: '2026-12-05T10:05:00Z' });
    await served.report({
      reporterName: 'desk-bench',
      authorization: benchKey,
      body: newer,
    });

    const response = await served.report({
      reporterName: 'desk-bench',
      authorization: benchKey,
      body: message(),
    });

    expect(response).toEqual({
      statusCode: 200,
      body: { outcome: 'unchanged' },
    });
    expect(
      (
        await served.statuses.find({
          ownerUserId: served.ownerId(),
          ...widgetsEpic,
        })
      )?.message,
    ).toEqual(newer);
    expect(served.eventsOf('mission.updated')).toHaveLength(1);
  });

  it('accepts a repeated report and changes nothing', async () => {
    const report = message();
    await served.report({
      reporterName: 'desk-bench',
      authorization: benchKey,
      body: report,
    });

    const response = await served.report({
      reporterName: 'desk-bench',
      authorization: benchKey,
      body: report,
    });

    expect(response.body).toEqual({ outcome: 'unchanged' });
    expect(served.statuses.size()).toBe(1);
    expect(served.eventsOf('mission.updated')).toHaveLength(1);
  });
});

describe('POST /api/agents/:reporterName/missions scopes', () => {
  it('refuses with 422 a snapshot taken over another scope than the report names', async () => {
    const report = message();
    report.payload.status.scope.id = '700';

    const response = await served.report({
      reporterName: 'desk-bench',
      authorization: benchKey,
      body: report,
    });

    expect(response.statusCode).toBe(422);
    expect(response.body).toMatchObject({ code: 'MISSION_SCOPE_MISMATCH' });
    expect(served.statuses.size()).toBe(0);
  });

  it('refuses with 400 a scope kind the standards do not define', async () => {
    const report = message();

    const response = await served.report({
      reporterName: 'desk-bench',
      authorization: benchKey,
      body: {
        ...report,
        payload: {
          ...report.payload,
          scope: { kind: 'ticket', id: '662' },
        },
      },
    });

    expect(response.statusCode).toBe(400);
    expect(served.statuses.size()).toBe(0);
  });
});

describe('POST /api/agents/:reporterName/missions snapshot versions', () => {
  it('refuses with 422 a snapshot of a version other than 1', async () => {
    const report = message();

    const response = await served.report({
      reporterName: 'desk-bench',
      authorization: benchKey,
      body: {
        ...report,
        payload: { ...report.payload, status: { v: 2, buckets: 'renamed' } },
      },
    });

    expect(response.statusCode).toBe(422);
    expect(response.body).toMatchObject({
      code: 'MISSION_STATUS_VERSION_UNSUPPORTED',
    });
    expect(served.statuses.size()).toBe(0);
  });

  it('refuses with 400 a version 1 snapshot that does not match its schema', async () => {
    const report = message();

    const response = await served.report({
      reporterName: 'desk-bench',
      authorization: benchKey,
      body: {
        ...report,
        payload: { ...report.payload, status: { v: 1 } },
      },
    });

    expect(response.statusCode).toBe(400);
    expect(served.statuses.size()).toBe(0);
  });
});

describe('POST /api/agents/:reporterName/missions reporters', () => {
  it('refuses with 403 an agent key reporting as another name', async () => {
    const agentKey = await served.keyFor(agent);

    const response = await served.report({
      reporterName: 'someone-else',
      authorization: agentKey,
      body: message(),
    });

    expect(response.statusCode).toBe(403);
    expect(response.body).toMatchObject({ code: 'AGENT_MISMATCH' });
    expect(served.statuses.size()).toBe(0);
  });

  it('accepts an agent key reporting as its own name', async () => {
    const agentKey = await served.keyFor(agent);

    const response = await served.report({
      reporterName: 'ci-reviewer',
      authorization: agentKey,
      body: message(),
    });

    expect(response.body).toEqual({ outcome: 'stored' });
  });

  it('refuses a request without a key', async () => {
    const response = await served.report({
      reporterName: 'desk-bench',
      authorization: '',
      body: message(),
    });

    expect(response.statusCode).toBe(401);
  });
});

describe('POST /api/agents/:reporterName/missions owners', () => {
  it('keeps each owner’s report apart and announces it only to them', async () => {
    const graceCookie = await served.accounts.signIn({
      email: 'grace@example.com',
    });
    const graceKey = await served.keyFor(otherBench, graceCookie);
    const graceId = served.accounts.personIdOf({ email: 'grace@example.com' });

    await served.report({
      reporterName: 'desk-bench',
      authorization: benchKey,
      body: message({ emittedAt: '2026-12-05T10:05:00Z' }),
    });
    const response = await served.report({
      reporterName: 'grace-bench',
      authorization: graceKey,
      body: message(),
    });

    expect(response.body).toEqual({ outcome: 'stored' });
    expect(served.statuses.size()).toBe(2);
    expect(
      served.eventsOf('mission.updated').map((event) => event.audience),
    ).toEqual([
      { kind: 'person', userId: served.ownerId() },
      { kind: 'person', userId: graceId },
    ]);
  });
});

describe('POST /api/agents/:reporterName/missions when the live stream fails', () => {
  it('still stores the report and answers 200', async () => {
    const failing = await MissionsHarness.start({ failingLiveEvents: true });
    try {
      const key = await failing.keyFor(bench);

      const response = await failing.report({
        reporterName: 'desk-bench',
        authorization: key,
        body: message(),
      });

      expect(response).toEqual({
        statusCode: 200,
        body: { outcome: 'stored' },
      });
      expect(failing.statuses.size()).toBe(1);
    } finally {
      await failing.stop();
    }
  });
});

describe('POST /api/agents/:reporterName/missions resumes', () => {
  const widgetsNotes = {
    repository: 'example/widgets',
    scopeKind: 'epic',
    scopeId: '662',
  } as const;

  const reportSession = (sessionId: string, emittedAt: string) =>
    served.report({
      reporterName: 'desk-bench',
      authorization: benchKey,
      body: message({ sessionId, emittedAt }),
    });

  it('a report from a new session records a resume', async () => {
    await reportSession('first', '2026-12-05T10:00:00Z');
    expect(
      await served.marks.find({
        ownerUserId: served.ownerId(),
        ...widgetsNotes,
      }),
    ).toBeNull();

    await reportSession('second', '2026-12-05T10:05:00Z');

    expect(
      await served.marks.find({
        ownerUserId: served.ownerId(),
        ...widgetsNotes,
      }),
    ).toEqual({ resumedAt: expect.any(Date), seenAt: null });
  });

  it('a failing resume record still stores the report, answers normally and announces it', async () => {
    await reportSession('first', '2026-12-05T10:00:00Z');
    const announced = served.eventsOf('mission.updated').length;
    vi.spyOn(served.marks, 'recordResume').mockRejectedValue(
      new Error('The marks table is down'),
    );

    const response = await reportSession('second', '2026-12-05T10:05:00Z');

    expect(response).toEqual({ statusCode: 200, body: { outcome: 'stored' } });
    expect(served.eventsOf('mission.updated')).toHaveLength(announced + 1);
    expect(served.statuses.size()).toBe(1);
  });

  it('a report from the same session records none', async () => {
    await reportSession('first', '2026-12-05T10:00:00Z');

    await reportSession('first', '2026-12-05T10:05:00Z');

    expect(
      await served.marks.find({
        ownerUserId: served.ownerId(),
        ...widgetsNotes,
      }),
    ).toBeNull();
  });

  it('an older report from another session records none', async () => {
    await reportSession('first', '2026-12-05T10:05:00Z');

    await reportSession('second', '2026-12-05T10:00:00Z');

    expect(
      await served.marks.find({
        ownerUserId: served.ownerId(),
        ...widgetsNotes,
      }),
    ).toBeNull();
  });
});
