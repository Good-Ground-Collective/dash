import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { bench } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import {
  missionIds,
  MissionStatusFixtures,
} from '#src/missions/__tests__/support/mission-status-fixtures.ts';
import { MissionsHarness } from '#src/missions/__tests__/support/missions-harness.ts';
import { otherWorkspaceId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';

let served: MissionsHarness;

beforeEach(async () => {
  served = await MissionsHarness.start();
});

afterEach(async () => {
  await served.stop();
});

const storedWindowSlackMs = 1000;

const receivedAtSchema = z.object({
  mission: z.object({ receivedAt: z.coerce.date() }),
});

const widgetsEpic = {
  nodeId: 'epicNode',
  url: 'https://github.com/example/widgets/issues/662',
};

describe('GET /objectives/:id/mission access', () => {
  it('answers 401 without a session', async () => {
    const response = await served.objectiveMission({
      id: 'epicNode',
      cookie: null,
    });

    expect(response.statusCode).toBe(401);
  });

  it('answers 404 for an objective the person has not got', async () => {
    const response = await served.objectiveMission({ id: 'unknownNode' });

    expect(response.statusCode).toBe(404);
  });

  it('answers 404 for an objective another workspace’s connection read', async () => {
    await served.trackObjectives({
      provider: 'github',
      epics: [widgetsEpic],
      connectedBy: missionIds.grace,
      workspaceId: otherWorkspaceId,
    });

    const response = await served.objectiveMission({ id: 'epicNode' });

    expect(response.statusCode).toBe(404);
  });
});

describe('GET /objectives/:id/mission no snapshot', () => {
  it('answers null when no snapshot matches', async () => {
    await served.trackObjectives({
      provider: 'github',
      epics: [
        {
          ...widgetsEpic,
          url: 'https://github.com/example/widgets/issues/700',
        },
      ],
    });
    await served.keepStatus({ changes: { repository: 'example/widgets' } });

    const response = await served.objectiveMission({ id: 'epicNode' });

    expect(response).toEqual({
      statusCode: 200,
      body: { mission: null, missionChat: null },
    });
  });

  it('answers null for a snapshot another person owns', async () => {
    await served.trackObjectives({ provider: 'github', epics: [widgetsEpic] });
    await served.keepStatus({ ownerUserId: missionIds.grace });

    const response = await served.objectiveMission({ id: 'epicNode' });

    expect(response.body).toEqual({ mission: null, missionChat: null });
  });
});

describe('GET /objectives/:id/mission matching', () => {
  it('answers the snapshot of a GitHub epic in its repository', async () => {
    await served.trackObjectives({ provider: 'github', epics: [widgetsEpic] });
    const before = Date.now() - storedWindowSlackMs;
    const report = await served.keepStatus({
      changes: { repository: 'example/widgets' },
    });
    await served.keepStatus({ changes: { repository: 'example/gadgets' } });

    const response = await served.objectiveMission({ id: 'epicNode' });

    expect(response).toEqual({
      statusCode: 200,
      body: {
        mission: {
          sessionId: MissionStatusFixtures.SESSION,
          harness: 'claude-code',
          repository: 'example/widgets',
          reportedAt: '2026-12-05T10:00:00.000Z',
          receivedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/),
          status: report.payload.status,
          stop: null,
          coveredBy: null,
        },
        missionChat: null,
      },
    });
    const { receivedAt } = receivedAtSchema.parse(response.body).mission;
    expect(receivedAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(receivedAt.getTime()).toBeLessThanOrEqual(
      Date.now() + storedWindowSlackMs,
    );
  });
});

describe('GET /objectives/:id/mission matching projects', () => {
  it('answers the newest snapshot of a GitHub Project among its owner’s repositories', async () => {
    await served.trackObjectives({
      provider: 'github',
      initiatives: [
        {
          nodeId: 'projectNode',
          url: 'https://github.com/orgs/example/projects/4',
        },
      ],
    });
    const project = { scopeId: '4', scopeKind: 'initiative' } as const;
    await served.keepStatus({
      changes: { ...project, repository: 'example/widgets' },
    });
    await served.keepStatus({
      changes: {
        ...project,
        repository: 'example/gadgets',
        emittedAt: '2026-12-05T11:00:00Z',
      },
    });
    await served.keepStatus({
      changes: {
        ...project,
        repository: 'other/widgets',
        emittedAt: '2026-12-05T12:00:00Z',
      },
    });

    const response = await served.objectiveMission({ id: 'projectNode' });

    expect(response.body).toMatchObject({
      mission: { repository: 'example/gadgets' },
    });
  });
});

describe('GET /objectives/:id/mission Jira matching', () => {
  it('answers the snapshot of a Jira epic and a Jira idea by key', async () => {
    await served.trackObjectives({
      provider: 'jira',
      initiatives: [
        { nodeId: '10001', url: 'https://acme.atlassian.net/browse/IDEA-1' },
      ],
      epics: [
        { nodeId: '10011', url: 'https://acme.atlassian.net/browse/DL-11' },
      ],
    });
    await served.keepStatus({
      changes: { repository: null, scopeId: 'DL-11' },
    });
    await served.keepStatus({
      changes: { repository: null, scopeId: 'IDEA-1', scopeKind: 'initiative' },
    });

    const epic = await served.objectiveMission({ id: '10011' });
    const idea = await served.objectiveMission({ id: '10001' });

    expect(epic.body).toMatchObject({ mission: { repository: null } });
    expect(idea.body).toMatchObject({ mission: { repository: null } });
  });
});

describe('GET /objectives/:id/mission after a report with new flight-rules values', () => {
  it('answers the stored snapshot with its unknown action and 200-character qualified ids', async () => {
    const report = MissionStatusFixtures.futureMessage();
    await served.trackObjectives({ provider: 'github', epics: [widgetsEpic] });

    const stored = await served.report({
      reporterName: 'desk-bench',
      authorization: await served.keyFor(bench),
      body: MissionStatusFixtures.asPrinted(report),
    });
    const response = await served.objectiveMission({ id: 'epicNode' });

    expect(stored).toEqual({ statusCode: 200, body: { outcome: 'stored' } });
    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({
      mission: { status: report.payload.status },
    });
    expect(response.body).toMatchObject({
      mission: {
        status: {
          run: {
            goAhead: {
              trustedLogins: ['review-bot[bot]'],
              bases: MissionStatusFixtures.BASES,
            },
          },
          startable: [
            { excludedBy: null, ticket: { repository: 'example/widgets' } },
          ],
        },
      },
    });
    const { mission } = z
      .object({
        mission: z.object({
          status: z.object({
            startable: z.tuple(
              [z.object({ ticket: z.object({ id: z.string() }) })],
              z.json(),
            ),
          }),
        }),
      })
      .parse(response.body);
    expect(mission.status.startable[0].ticket.id).toHaveLength(200);
  });
});

describe('GET /objectives/:id/mission after a report from a repository with two clones', () => {
  it('answers the repositories with no clone path and no local path', async () => {
    await served.trackObjectives({ provider: 'github', epics: [widgetsEpic] });

    const stored = await served.report({
      reporterName: 'desk-bench',
      authorization: await served.keyFor(bench),
      body: MissionStatusFixtures.asPrintedWithAmbiguousClone(
        MissionStatusFixtures.message(),
      ),
    });
    const response = await served.objectiveMission({ id: 'epicNode' });

    expect(stored).toEqual({ statusCode: 200, body: { outcome: 'stored' } });
    expect(JSON.stringify(response.body)).not.toContain('clonePath');
    expect(JSON.stringify(response.body)).not.toContain('/Users/example');
    expect(response.body).toMatchObject({
      mission: {
        status: {
          startable: [
            {
              repository: 'example/widgets',
              reasons: [
                {
                  code: 'repository-ambiguous-clone',
                  detail:
                    'example/widgets has no single local clone: [local path], [local path]',
                },
              ],
            },
          ],
          repositories: [
            {
              repository: 'example/widgets',
              signals: 'unread',
              policyMode: null,
              warning:
                'example/widgets has no single local clone: [local path], [local path]',
            },
          ],
          warnings: [
            'could not look for a clone of example/api: open [local path]',
          ],
        },
      },
    });
  });
});
