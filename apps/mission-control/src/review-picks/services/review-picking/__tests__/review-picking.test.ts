import { describe, expect, it } from 'vitest';

import { ReviewPickRequesterLeftError } from '#src/review-picks/errors.ts';
import { ReviewPickDiffs } from '#src/review-picks/__tests__/support/review-pick-diffs.ts';
import { FakeOpenAi } from '#src/spend/__tests__/support/fake-open-ai.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import {
  graceId,
  nodeId,
  now,
  otherWorkspaceId,
  ReviewPickingRig,
} from '#src/review-picks/__tests__/support/review-picking-rig.ts';

describe('BudgetedReviewPicking judging', () => {
  it('says not_configured without settings, without reading the diff or storing anything', async () => {
    const rig = new ReviewPickingRig({
      openai: new FakeOpenAi(),
      configured: false,
    });

    await expect(rig.run()).resolves.toEqual({ status: 'not_configured' });

    expect(rig.diffs.reads).toEqual([]);
    expect(rig.spend.recorded).toEqual([]);
    await expect(rig.latest()).resolves.toBeNull();
  });

  it('says budget_reached once what is left no longer covers a worst-case call', async () => {
    const openai = new FakeOpenAi();
    const rig = new ReviewPickingRig({ openai, monthlyBudgetMicroUsd: 1_000 });

    await expect(rig.run()).resolves.toEqual({ status: 'budget_reached' });

    expect(openai.requests).toEqual([]);
    expect(rig.diffs.reads).toEqual([]);
    expect(rig.spend.recorded).toEqual([]);
    await expect(rig.latest()).resolves.toBeNull();
  });

  it('stores nothing when it only judges', async () => {
    const openai = new FakeOpenAi().replyWithDraft({
      draft: {
        picks: [{ ref: 'h1', reason: 'Charges before checking stock.' }],
      },
    });
    const rig = new ReviewPickingRig({ openai });

    await rig.picking.judge({
      userId: graceId,
      workspaceId: foundingWorkspaceId,
      nodeId,
      now,
    });

    expect(rig.spend.recorded).toEqual([]);
    await expect(rig.latest()).resolves.toBeNull();
  });

  it('reads the diff at the byte cap from settings', async () => {
    const openai = new FakeOpenAi().replyWithDraft({ draft: { picks: [] } });
    const rig = new ReviewPickingRig({ openai });

    await rig.run();

    expect(rig.diffs.reads).toEqual([
      {
        workspaceId: foundingWorkspaceId,
        userId: graceId,
        nodeId,
        maxBytes: 120_000,
      },
    ]);
  });
});

describe('BudgetedReviewPicking at one workspace’s cap', () => {
  it('still calls the model for another workspace', async () => {
    const openai = new FakeOpenAi().replyWithDraft({
      draft: {
        picks: [{ ref: 'h1', reason: 'Charges before checking stock.' }],
      },
    });
    const rig = new ReviewPickingRig({ openai });
    await rig.spend.record({
      workspaceId: foundingWorkspaceId,
      userId: graceId,
      pullRequestNodeId: nodeId,
      headSha: 'abc123',
      model: null,
      tokens: { input: 0, cachedInput: 0, output: 0, reasoning: 0 },
      costMicroUsd: 10_000_000,
      spentAt: now,
    });
    const asked = { userId: graceId, nodeId, now };

    const capped = await rig.picking.judge({
      ...asked,
      workspaceId: foundingWorkspaceId,
    });
    const other = await rig.picking.judge({
      ...asked,
      workspaceId: otherWorkspaceId,
    });

    expect([capped.status, other.status]).toEqual(['budget_reached', 'picked']);
    expect(openai.requests).toHaveLength(1);
  });
});

describe('BudgetedReviewPicking for someone who left', () => {
  it('reads no diff and makes no call once the person is no longer in the workspace', async () => {
    const openai = new FakeOpenAi();
    const rig = new ReviewPickingRig({ openai });
    rig.members.leave({ userId: graceId, workspaceId: foundingWorkspaceId });

    await expect(rig.run()).rejects.toThrow(ReviewPickRequesterLeftError);

    expect(rig.diffs.reads).toEqual([]);
    expect(openai.requests).toEqual([]);
  });
});

describe('BudgetedReviewPicking settling', () => {
  it('meters the call and stores the picks at the head the diff was read at', async () => {
    const openai = new FakeOpenAi().replyWithDraft({
      draft: {
        picks: [
          { ref: 'h3', reason: 'Charges before checking stock.' },
          { ref: 'h8', reason: 'Not a real hunk.' },
        ],
      },
    });
    const rig = new ReviewPickingRig({
      openai,
      diff: ReviewPickDiffs.diff(ReviewPickDiffs.twoFiles().files, {
        truncated: true,
      }),
    });

    await rig.run();

    expect(openai.requests[0]?.input).toContain('"ref":"h3"');
    expect(rig.spend.recorded).toEqual([
      expect.objectContaining({
        userId: graceId,
        pullRequestNodeId: nodeId,
        headSha: 'abc123',
        model: 'gpt-test-2026-11-01',
        costMicroUsd: 200,
        spentAt: now,
      }),
    ]);
    await expect(rig.latest()).resolves.toMatchObject({
      status: 'picked',
      headSha: 'abc123',
      truncated: true,
      dropped: 1,
      model: 'gpt-test-2026-11-01',
      failure: null,
      pickedAt: now,
      picks: [
        {
          path: 'src/checkout.ts',
          reason: 'Charges before checking stock.',
        },
      ],
    });
  });
});

describe('BudgetedReviewPicking settling other outcomes', () => {
  it('stores an empty set for a diff with no hunks, with no call and no spend', async () => {
    const openai = new FakeOpenAi();
    const rig = new ReviewPickingRig({
      openai,
      diff: ReviewPickDiffs.diff([ReviewPickDiffs.file('logo.png', [])]),
    });

    await expect(rig.run()).resolves.toMatchObject({ status: 'empty' });

    expect(openai.requests).toEqual([]);
    expect(rig.spend.recorded).toEqual([]);
    await expect(rig.latest()).resolves.toMatchObject({
      status: 'empty',
      picks: [],
      headSha: 'abc123',
      model: null,
    });
  });

  it('stores a failed call as failed, with its reason and its spend', async () => {
    const openai = new FakeOpenAi().replyRefusal({
      usage: {
        inputTokens: 2_000_000,
        cachedTokens: 0,
        outputTokens: 0,
        reasoningTokens: 0,
      },
    });
    const rig = new ReviewPickingRig({ openai });

    await expect(rig.run()).resolves.toMatchObject({
      status: 'failed',
      reason: 'refused',
    });

    await expect(rig.spent()).resolves.toBe(200_000);
    await expect(rig.latest()).resolves.toMatchObject({
      status: 'failed',
      failure: 'refused',
      picks: [],
    });
  });
});

describe('BudgetedReviewPicking settling failures', () => {
  it('settles a body that is not JSON as an unreadable failure instead of rejecting', async () => {
    const rig = new ReviewPickingRig({
      openai: new FakeOpenAi().replyWithMalformedBody(),
    });

    await expect(rig.run()).resolves.toMatchObject({
      status: 'failed',
      reason: 'unreadable',
    });

    await expect(rig.latest()).resolves.toMatchObject({
      status: 'failed',
      failure: 'unreadable',
    });
  });

  it('replaces the stored set when the pull request is picked again', async () => {
    const openai = new FakeOpenAi()
      .replyWithDraft({ draft: { picks: [{ ref: 'h1', reason: 'First.' }] } })
      .replyWithError(500);
    const rig = new ReviewPickingRig({ openai });

    await rig.run();
    await rig.run();

    await expect(rig.latest()).resolves.toMatchObject({
      status: 'failed',
      failure: 'provider',
    });
    await expect(rig.spent()).resolves.toBe(200);
  });
});
