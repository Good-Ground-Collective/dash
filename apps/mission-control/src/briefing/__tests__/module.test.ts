import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { LinkedGithubAccounts } from '#src/connections/__tests__/support/linked-github-accounts.ts';
import {
  briefedPersonId,
  BriefingWorld,
  otherPersonId,
  syncedAt,
} from '#src/briefing/__tests__/support/briefing-world.ts';
import {
  briefingDraft,
  BriefingWriterHarness,
} from '#src/briefing/__tests__/support/briefing-writer-harness.ts';
import { pricedModels } from '#src/briefing/__tests__/support/workflows/written-briefing.ts';
import { SampleSnapshot } from '#src/briefing/__tests__/support/sample-snapshot.ts';
import { TwoStockedWorkspaces } from '#src/briefing/__tests__/support/stocked/two-stocked-workspaces.ts';
import {
  fixedNow,
  ObjectivesFixtures,
  personalId,
  otherWorkspaceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

describe('SourcedBriefingSnapshot objectives of one workspace', () => {
  it('holds an objective two of the workspace’s connections read once', async () => {
    const world = await new BriefingWorld().storeObjectives();
    world.objectives.add(
      ObjectivesFixtures.target({
        connectionId: personalId,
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
      workspaceId: foundingWorkspaceId,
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

describe('SourcedBriefingSnapshot overlays across workspaces', () => {
  it('gives each objective the overlay of the workspace asked for', async () => {
    const world = await new BriefingWorld().storeObjectives();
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
    await world.overlays.save({
      workspaceId: foundingWorkspaceId,
      userId: otherPersonId,
      id: 'PVT_docs',
      changes: { priority: 'P1' },
    });
    await world.overlays.save({
      workspaceId: otherWorkspaceId,
      userId: briefedPersonId,
      id: 'PVT_docs',
      changes: { priority: 'P3' },
    });

    const ours = await world.digest();
    const theirs = await world.digest(briefedPersonId, otherWorkspaceId);

    expect(
      [ours, theirs].map(({ objectives }) =>
        objectives
          .filter(({ title }) => title === 'Docs')
          .map(({ priority }) => priority),
      ),
    ).toEqual([['P1'], ['P3']]);
  });
});

describe('SourcedBriefingSnapshot GitHub work and linked accounts', () => {
  it('counts a member’s own work on a shared connection as theirs, and not its owner’s', async () => {
    const world = await new BriefingWorld().storeGithub();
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

describe('A briefing for a person in two workspaces', () => {
  const previousBriefingAt = new Date('2026-11-24T00:00:00.000Z');

  const inputFor = async (world: BriefingWorld, workspaceId: string) => {
    const harness = new BriefingWriterHarness();
    harness.fake.replyWithDraft({ draft: briefingDraft });
    await harness.write(
      await world.snapshot().of({
        userId: briefedPersonId,
        workspaceId,
        now: fixedNow,
        previousBriefingAt,
      }),
    );
    return z.string().parse(harness.fake.requests[0]?.input);
  };

  it('sends the model nothing of the other workspace, in any section', async () => {
    const alone = await TwoStockedWorkspaces.stock(new BriefingWorld(), {
      workspaceId: foundingWorkspaceId,
    });
    const both = await TwoStockedWorkspaces.build();

    const input = await inputFor(both, foundingWorkspaceId);
    const other = await both.digest(briefedPersonId, otherWorkspaceId);

    expect(input).toBe(await inputFor(alone, foundingWorkspaceId));
    expect(input).not.toMatch(/zebra|2031-03-07/iu);
    expect(await inputFor(both, otherWorkspaceId)).toMatch(/zebra/iu);
    expect(other.objectives.length).toBeGreaterThan(0);
    expect(JSON.stringify(other.objectives)).toContain('2031-03-07');
    for (const [section, count] of Object.entries(other.counts)) {
      expect({ section, stocked: count > 0 }).toEqual({
        section,
        stocked: true,
      });
    }
    expect(other.connections).toHaveLength(2);
  });
});

describe('the briefing writer with two models', () => {
  it('asks each model by name and charges its own prices for the same tokens', async () => {
    const harness = new BriefingWriterHarness();
    const usage = {
      inputTokens: 2000,
      cachedTokens: 0,
      outputTokens: 600,
      reasoningTokens: 0,
    };
    harness.fake.replyWithDraft({ draft: briefingDraft, usage });
    harness.fake.replyWithDraft({ draft: briefingDraft, usage });
    const [cheap, dear] = pricedModels;
    const snapshot = SampleSnapshot.build();

    const first = await harness.writer.write(snapshot, cheap);
    const second = await harness.writer.write(snapshot, dear);

    expect(harness.fake.requests).toMatchObject([
      { model: cheap.model },
      { model: dear.model },
    ]);
    expect([first.costMicroUsd, second.costMicroUsd]).toEqual([500, 5000]);
    expect(second.prices).toEqual(dear.prices);
    expect(
      harness.writer.worstCaseCostMicroUsd(snapshot, dear),
    ).toBeGreaterThan(harness.writer.worstCaseCostMicroUsd(snapshot, cheap));
  });
});
