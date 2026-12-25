import { describe, expect, it } from 'vitest';

import {
  StockedWorld,
  nobodyId,
} from '#src/briefing/__tests__/support/stocked/stocked-world.ts';
import {
  stockedAgents,
  stockedBenches,
} from '#src/briefing/__tests__/support/stocked/stocked-agent-sections.ts';
import {
  elsewhere,
  elsewhereActivity,
  elsewhereConnection,
} from '#src/briefing/__tests__/support/stocked/second-workspace-github.ts';
import { forbiddenInSnapshot } from '#src/briefing/__tests__/support/stocked/forbidden-in-snapshot.ts';
import { StoredAgentSessions } from '#src/briefing/__tests__/support/stored-agent-sessions.ts';
import {
  BriefingWorld,
  briefedPersonId,
  otherPersonId,
  syncedAt,
} from '#src/briefing/__tests__/support/briefing-world.ts';
import { briefingSnapshotSchema } from '#src/briefing/contracts/briefing-snapshot.ts';
import { briefingLimits } from '#src/briefing/definitions/briefing-limits/briefing-limits.ts';
import { fixedNow } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { GithubFeedFixtures } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

describe('briefingSnapshotSchema links', () => {
  it.each([
    ['https://github.com/acme/app/pull/1', true],
    ['javascript:alert(1)', false],
    ['data:text/html,<script>alert(1)</script>', false],
  ])('parses an item link of %s: %s', async (url, accepted) => {
    const world = await StockedWorld.build();
    const digest = await world.digest();

    const parsed = briefingSnapshotSchema.safeParse({
      ...digest,
      objectives: digest.objectives.map((objective) => ({ ...objective, url })),
    });

    expect(parsed.success).toBe(accepted);
  });
});

describe('SourcedBriefingSnapshot assembly', () => {
  it('assembles every section for the person, parsing against the schema', async () => {
    const world = await StockedWorld.build();

    const digest = await world.digest();

    expect(briefingSnapshotSchema.safeParse(digest).success).toBe(true);
    expect(digest.takenAt).toBe('2026-11-26T12:00:00.000Z');
    expect(
      digest.objectives
        .filter(({ kind }) => kind === 'initiative')
        .map(({ title }) => title),
    ).toEqual(['Launch', 'Billing', 'Docs']);
    expect(digest.github.reviewRequests.map(({ number }) => number)).toEqual([
      1,
    ]);
    expect(digest.github.myPullRequests.map(({ number }) => number)).toEqual([
      2,
    ]);
    expect(digest.github.failedRuns.map(({ runNumber }) => runNumber)).toEqual([
      9,
    ]);
    expect(digest.github.assignedIssues.map(({ number }) => number)).toEqual([
      5,
    ]);
    expect(
      digest.connections.map(({ source, accountLogin }) => ({
        source,
        accountLogin,
      })),
    ).toEqual([
      { source: 'objectives', accountLogin: 'acme' },
      { source: 'github', accountLogin: 'acme' },
    ]);
    for (const connection of digest.connections) {
      expect(connection).not.toHaveProperty('truncated');
    }
    expect(digest.counts).toEqual({
      objectives: 6,
      reviewRequests: 1,
      myPullRequests: 1,
      failedRuns: 1,
      assignedIssues: 1,
      agents: 2,
      benches: 2,
    });
  });
});

describe('SourcedBriefingSnapshot connection staleness', () => {
  it.each([
    [false, 'exactly at the threshold before the snapshot', 0],
    [true, 'just past the threshold before the snapshot', 1],
  ])(
    'reports stale %s for a connection synced %s',
    async (stale, _name, extra) => {
      const world = await new BriefingWorld().storeObjectives();

      const digest = await world.snapshot().of({
        userId: briefedPersonId,
        now: new Date(
          syncedAt.getTime() +
            briefingLimits.staleConnectionMilliseconds +
            extra,
        ),
        previousBriefingAt: null,
      });

      expect(digest.connections.map((connection) => connection.stale)).toEqual([
        stale,
      ]);
    },
  );

  it('marks a connection that has never synced as stale', async () => {
    const world = new BriefingWorld();
    world.github.add(GithubFeedFixtures.target());

    const digest = await world.digest();

    expect(digest.connections).toMatchObject([
      { lastSyncedAt: null, stale: true },
    ]);
  });
});

describe('SourcedBriefingSnapshot refs', () => {
  it('gives every item a unique ref and its URL where one exists', async () => {
    const world = await StockedWorld.build();

    const digest = await world.digest();

    const items = [
      ...digest.objectives,
      ...digest.github.reviewRequests,
      ...digest.github.myPullRequests,
      ...digest.github.failedRuns,
      ...digest.github.assignedIssues,
      ...digest.agents,
      ...digest.benches,
      ...digest.connections,
    ];
    const refs = items.map(({ ref }) => ref);
    expect(new Set(refs).size).toBe(refs.length);
    expect(digest.objectives.map(({ ref }) => ref)).toEqual([
      'o1',
      'o2',
      'o3',
      'o4',
      'o5',
      'o6',
    ]);
    expect(digest.objectives[1]?.initiativeRef).toBe('o1');
    expect(digest.github.failedRuns[0]).toMatchObject({
      ref: 'run1',
      url: 'https://github.com/acme/app/actions/runs/9',
    });
    expect(digest.github.myPullRequests[0]?.ref).toBe('pr1');
    expect(
      digest.objectives.every(({ url }) => url.startsWith('https://')),
    ).toBe(true);
  });
});

describe('SourcedBriefingSnapshot agents', () => {
  it('reads agents from the person’s service accounts and benches from their latest session', async () => {
    const world = await StockedWorld.build();

    const digest = await world.digest();

    expect(digest.agents).toEqual(stockedAgents);
    expect(digest.benches).toEqual(stockedBenches);
  });
});

describe('SourcedBriefingSnapshot benches over the cap', () => {
  it('keeps the benches with the most recent heartbeat and counts them all', async () => {
    const world = new BriefingWorld();
    await world.storeObjectives();
    await world.storeGithub();
    const total = briefingLimits.benches + 1;
    for (let index = 0; index < total; index += 1) {
      const id = `20000000-0000-4000-8000-${String(index + 100).padStart(12, '0')}`;
      await world.addBench({ id, benchId: `bench-${index}` });
    }
    world.sessions.add(
      StoredAgentSessions.state({
        reportedBy: `20000000-0000-4000-8000-${String(total + 99).padStart(12, '0')}`,
        sessionId: 'session-newest',
        benchId: `bench-${total - 1}`,
      }),
    );

    const digest = await world.digest();

    expect(digest.counts.benches).toBe(total);
    expect(digest.benches).toHaveLength(briefingLimits.benches);
    expect(digest.benches[0]).toEqual(
      expect.objectContaining({
        benchId: `bench-${total - 1}`,
        lastHeartbeatAt: '2026-11-26T11:00:00.000Z',
      }),
    );
  });
});

describe('SourcedBriefingSnapshot secrets', () => {
  it('leaves out secrets and personal data', async () => {
    const world = await StockedWorld.build();

    const digest = await world.digest();

    const serialized = JSON.stringify(digest);
    for (const forbidden of forbiddenInSnapshot) {
      expect(serialized).not.toMatch(forbidden);
    }
  });

  it('shows a person with nothing stored an empty snapshot', async () => {
    const world = await StockedWorld.build();

    const digest = await world.digest(nobodyId);

    expect(digest.objectives).toEqual([]);
    expect(digest.connections).toEqual([]);
    expect(digest.agents).toEqual([]);
    expect(digest.counts.agents).toBe(0);
  });
});

describe('SourcedBriefingSnapshot since the last briefing', () => {
  it('looks back 24 hours when the person has no earlier briefing', async () => {
    const world = await StockedWorld.build();

    const digest = await world.digest();

    expect(digest.sinceLastBriefing).toMatchObject({
      since: '2026-11-25T12:00:00.000Z',
      previousBriefingAt: null,
    });
  });

  it('starts at the previous briefing and carries closed objectives with refs', async () => {
    const world = await StockedWorld.build();
    const previousBriefingAt = new Date('2026-11-24T00:00:00.000Z');

    const digest = await world
      .snapshot()
      .of({ userId: briefedPersonId, now: fixedNow, previousBriefingAt });

    const { sinceLastBriefing } = digest;
    expect(sinceLastBriefing.previousBriefingAt).toBe(
      '2026-11-24T00:00:00.000Z',
    );
    expect(sinceLastBriefing.changes.map(({ title }) => title)).toEqual([
      'Archive',
      'Epic E1',
    ]);
    expect(sinceLastBriefing.changes.map(({ ref }) => ref)).toEqual([
      'ch1',
      'ch2',
    ]);
    expect(sinceLastBriefing.changes[1]).toMatchObject({
      change: 'started',
      ticketsClosed: 1,
      initiativeTitle: 'Launch',
    });
    expect(briefingSnapshotSchema.safeParse(digest).success).toBe(true);
  });
});

describe('SourcedBriefingSnapshot GitHub work across workspaces', () => {
  it('shows a person who connected nothing their workspace’s connection, with none of its work counted as theirs', async () => {
    const world = await new BriefingWorld().storeGithub();
    world.join(foundingWorkspaceId, otherPersonId);

    const digest = await world.digest(otherPersonId);

    expect(digest.connections).toMatchObject([
      { source: 'github', accountLogin: 'acme' },
    ]);
    expect(digest.github.failedRuns.map(({ runNumber }) => runNumber)).toEqual([
      9,
    ]);
    expect(digest.counts).toMatchObject({
      failedRuns: 1,
      reviewRequests: 0,
      myPullRequests: 0,
      assignedIssues: 0,
    });
  });

  it('holds the GitHub work of both workspaces of a person in two', async () => {
    const world = await new BriefingWorld().storeGithub();
    world.join(elsewhere);
    await world.storeGithub(elsewhereActivity, elsewhereConnection);

    const digest = await world.digest();

    const { reviewRequests, myPullRequests } = digest.github;
    expect(reviewRequests.map(({ number }) => number).toSorted()).toEqual([
      1, 3,
    ]);
    expect(myPullRequests.map(({ number }) => number).toSorted()).toEqual([
      2, 4,
    ]);
    expect(digest.connections).toHaveLength(2);
  });

  it('counts a failed run once when a colleague’s connection also saw it', async () => {
    const world = await new BriefingWorld().storeGithub();
    await world.storeGithub(GithubFeedFixtures.activity(), {
      connectionId: elsewhereConnection.connectionId,
      connectedBy: otherPersonId,
    });

    const digest = await world.digest();

    expect(digest.connections).toHaveLength(2);
    expect(digest.counts).toMatchObject({ failedRuns: 1, reviewRequests: 1 });
  });

  it('holds nothing of a workspace the person does not belong to', async () => {
    const world = await new BriefingWorld().storeGithub(
      elsewhereActivity,
      elsewhereConnection,
    );

    const digest = await world.digest();

    expect(digest.connections).toEqual([]);
    expect(digest.counts).toMatchObject({
      failedRuns: 0,
      reviewRequests: 0,
      myPullRequests: 0,
      assignedIssues: 0,
    });
  });
});
