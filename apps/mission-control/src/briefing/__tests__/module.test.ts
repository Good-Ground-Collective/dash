import { describe, expect, it } from 'vitest';

import { LinkedGithubAccounts } from '#src/connections/__tests__/support/linked-github-accounts.ts';
import {
  briefedPersonId,
  BriefingWorld,
  otherPersonId,
  syncedAt,
} from '#src/briefing/__tests__/support/briefing-world.ts';
import {
  fixedNow,
  ObjectivesFixtures,
  personalId,
  otherWorkspaceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';

describe('SourcedBriefingSnapshot objectives across workspaces', () => {
  it('holds an objective two of the person’s workspaces read once', async () => {
    const world = await new BriefingWorld().storeObjectives();
    world.join(otherWorkspaceId);
    world.objectives.add(
      ObjectivesFixtures.target({
        connectionId: personalId,
        workspaceId: otherWorkspaceId,
        account: { login: 'beta', kind: 'organization' },
      }),
    );
    await world.objectives.replace({
      connectionId: personalId,
      records: TrackerRecords.from(ObjectivesFixtures.snapshot()),
      truncated: false,
      droppedKeys: [],
      syncedAt,
    });

    const digest = await world.snapshot().of({
      userId: briefedPersonId,
      now: fixedNow,
      previousBriefingAt: new Date('2026-11-24T00:00:00.000Z'),
    });

    expect(digest.counts.objectives).toBe(6);
    expect(digest.sinceLastBriefing.totals.ticketsClosed).toBe(1);
    expect(digest.sinceLastBriefing.changes.map(({ title }) => title)).toEqual([
      'Archive',
      'Epic E1',
    ]);
    expect(digest.connections.map(({ accountLogin }) => accountLogin)).toEqual([
      'acme',
      'beta',
    ]);
  });
});

describe('SourcedBriefingSnapshot GitHub work and linked accounts', () => {
  it('counts a member’s own work on a shared connection as theirs, and not its owner’s', async () => {
    const world = await new BriefingWorld().storeGithub();
    world.join(foundingWorkspaceId, otherPersonId);
    LinkedGithubAccounts.link({
      linkedAccounts: world.linkedAccounts,
      userId: otherPersonId,
      login: 'grace',
    });

    const digest = await world.digest(otherPersonId);

    expect(digest.github.myPullRequests.map(({ number }) => number)).toEqual([
      1,
    ]);
    expect(digest.counts).toMatchObject({
      reviewRequests: 0,
      assignedIssues: 1,
    });
  });

  it('counts nothing as theirs once the person has no linked account', async () => {
    const world = await new BriefingWorld().storeGithub();
    world.linkedAccounts.rows.clear();

    const digest = await world.digest();

    expect(digest.counts).toMatchObject({
      failedRuns: 1,
      reviewRequests: 0,
      myPullRequests: 0,
      assignedIssues: 0,
    });
  });
});
