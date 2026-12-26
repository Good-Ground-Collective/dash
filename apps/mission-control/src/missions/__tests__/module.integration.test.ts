import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  bench,
  otherBench,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { ElsewhereBench } from '#src/missions/__tests__/support/elsewhere-bench.ts';
import { MissionStatusFixtures } from '#src/missions/__tests__/support/mission-status-fixtures.ts';
import { MissionsHarness } from '#src/missions/__tests__/support/missions-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let served: MissionsHarness;
let benchKey: string;

beforeEach(async () => {
  served = await MissionsHarness.start();
  benchKey = await served.keyFor(bench);
  await served.trackObjectives({
    provider: 'github',
    epics: [
      {
        nodeId: 'epicNode',
        url: 'https://github.com/example/widgets/issues/662',
      },
    ],
  });
});

afterEach(async () => {
  await served.stop();
});

describe('POST /api/agents/:reporterName/missions workspaces', () => {
  it('keeps one snapshot for a scope two members report in one workspace', async () => {
    const graceCookie = await served.accounts.signIn({
      email: 'grace@example.com',
    });
    const graceKey = await served.keyFor(otherBench, graceCookie);

    await served.report({
      reporterName: 'desk-bench',
      authorization: benchKey,
      body: MissionStatusFixtures.message(),
    });
    await served.report({
      reporterName: 'grace-bench',
      authorization: graceKey,
      body: MissionStatusFixtures.message({
        emittedAt: '2026-12-05T10:05:00Z',
      }),
    });

    expect(served.statuses.size()).toBe(1);
  });

  it('keeps each workspace’s report apart and announces it only there', async () => {
    const elsewhere = await ElsewhereBench.create(served);

    await served.report({
      reporterName: 'desk-bench',
      authorization: benchKey,
      body: MissionStatusFixtures.message({
        emittedAt: '2026-12-05T10:05:00Z',
      }),
    });
    const response = await served.report({
      reporterName: 'grace-bench',
      authorization: elsewhere.authorization,
      body: MissionStatusFixtures.message(),
    });

    expect(response.body).toEqual({ outcome: 'stored' });
    expect(served.statuses.size()).toBe(2);
    expect(
      served.eventsOf('mission.updated').map((event) => event.audience),
    ).toEqual([
      { kind: 'workspace', workspaceId: foundingWorkspaceId },
      { kind: 'workspace', workspaceId: elsewhere.workspaceId },
    ]);
  });
});

/** Two sessions reporting the epic, one from each of two people's keys. */
class ReportingSessions {
  static readonly ADA_SESSION = 'session-ada';
  static readonly GRACE_SESSION = 'session-grace';

  static async report(
    authorization: string,
    sessionId: string,
    emittedAt: string,
  ): Promise<void> {
    await served.report({
      reporterName: 'studio-mac',
      authorization,
      body: MissionStatusFixtures.message({
        sessionId,
        emittedAt,
        title: sessionId,
      }),
    });
  }

  /** The stops the key collects. */
  static async stopsFor(authorization: string) {
    const response = await served.fetchStops({
      reporterName: 'studio-mac',
      authorization,
    });
    return response.body;
  }

  static stopping(sessionId: string) {
    return { stops: [{ payload: { sessionId } }] };
  }
}

describe('POST /objectives/:id/mission/stop with two people on one scope', () => {
  it('stops the session of the latest report, at the key that reported it', async () => {
    const graceCookie = await served.accounts.signIn({
      email: 'grace@example.com',
    });
    const graceKey = await served.keyFor(otherBench, graceCookie);
    await ReportingSessions.report(
      benchKey,
      ReportingSessions.ADA_SESSION,
      '2026-12-05T10:00:00Z',
    );
    await ReportingSessions.report(
      graceKey,
      ReportingSessions.GRACE_SESSION,
      '2026-12-05T10:05:00Z',
    );

    await served.requestStop({ id: 'epicNode' });

    await expect(ReportingSessions.stopsFor(benchKey)).resolves.toEqual({
      stops: [],
    });
    await expect(ReportingSessions.stopsFor(graceKey)).resolves.toMatchObject(
      ReportingSessions.stopping(ReportingSessions.GRACE_SESSION),
    );
  });
});

describe('the missions of two workspaces over one scope', () => {
  let elsewhere: Awaited<ReturnType<typeof ElsewhereBench.create>>;

  beforeEach(async () => {
    elsewhere = await ElsewhereBench.create(served);
    await served.trackObjectives({
      provider: 'github',
      connectedBy: served.accounts.personIdOf({ email: 'grace@example.com' }),
      workspaceId: elsewhere.workspaceId,
      epics: [
        {
          nodeId: 'graceNode',
          url: 'https://github.com/example/widgets/issues/662',
        },
      ],
    });
    await ReportingSessions.report(
      benchKey,
      ReportingSessions.ADA_SESSION,
      '2026-12-05T10:00:00Z',
    );
    await ReportingSessions.report(
      elsewhere.authorization,
      ReportingSessions.GRACE_SESSION,
      '2026-12-05T10:05:00Z',
    );
  });

  it('are each read by their own workspace alone', async () => {
    const ours = await served.objectiveMission({ id: 'epicNode' });
    const theirs = await served.objectiveMission({
      id: 'graceNode',
      cookie: elsewhere.cookie,
    });

    expect(JSON.stringify(ours.body)).toContain(ReportingSessions.ADA_SESSION);
    expect(JSON.stringify(ours.body)).not.toContain(
      ReportingSessions.GRACE_SESSION,
    );
    expect(JSON.stringify(theirs.body)).toContain(
      ReportingSessions.GRACE_SESSION,
    );
    expect(JSON.stringify(theirs.body)).not.toContain(
      ReportingSessions.ADA_SESSION,
    );
  });

  it('are each stopped by their own workspace’s request', async () => {
    await served.requestStop({ id: 'epicNode' });

    await expect(
      ReportingSessions.stopsFor(elsewhere.authorization),
    ).resolves.toEqual({ stops: [] });

    await served.requestStop({ id: 'graceNode', cookie: elsewhere.cookie });

    await expect(ReportingSessions.stopsFor(benchKey)).resolves.toMatchObject(
      ReportingSessions.stopping(ReportingSessions.ADA_SESSION),
    );
    await expect(
      ReportingSessions.stopsFor(elsewhere.authorization),
    ).resolves.toMatchObject(
      ReportingSessions.stopping(ReportingSessions.GRACE_SESSION),
    );
  });
});
