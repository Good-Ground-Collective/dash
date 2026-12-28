import { describe, expect, it } from 'vitest';

import type { MajorBreakDecision } from '#src/github-feed/contracts/major-break-decision/major-break-decision.ts';
import { InMemoryMajorBreakDecisions } from '#src/github-feed/repositories/major-break-decisions/__tests__/support/in-memory-major-break-decisions.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const now = new Date('2026-12-04T12:00:00.000Z');
const day = 86_400_000;
const user = {
  workspaceId: foundingWorkspaceId,
  userId: 'user-a',
  connectionId: 'connection-1',
};

const raised: MajorBreakDecision = {
  repository: 'acme/widgets',
  workflow: 'ci',
  branch: 'main',
  runNumber: 9,
  runUrl: 'https://github.com/acme/widgets/actions/runs/9',
  ranAt: now,
  outcome: 'raised',
  reason: 'rule',
  rule: { repository: 'acme-*', pattern: 'ci' },
};

describe('MajorBreakDecisionRepository as the in-memory fake keeps decisions', () => {
  it('prunes on a read that decides nothing, so nothing from before the window is reported', async () => {
    const decisions = new InMemoryMajorBreakDecisions();
    await decisions.record({ ...user, decisions: [raised], decidedAt: now });
    const later = new Date(now.getTime() + 8 * day);

    await decisions.record({ ...user, decisions: [], decidedAt: later });
    await decisions.pruneExpired({ userId: user.userId, decidedAt: later });

    expect(
      await decisions.since({
        workspaceId: foundingWorkspaceId,
        userId: user.userId,
        since: new Date(later.getTime() - 7 * day),
      }),
    ).toEqual([]);
    expect(
      await decisions.firstDecidedAt({
        workspaceId: foundingWorkspaceId,
        userId: user.userId,
      }),
    ).toBeNull();
  });

  it('windows on when a decision was first reached and keeps the rule it first matched', async () => {
    const decisions = new InMemoryMajorBreakDecisions();
    await decisions.record({
      ...user,
      decisions: [raised],
      decidedAt: new Date(now.getTime() - 6 * day),
    });
    await decisions.record({
      ...user,
      decisions: [{ ...raised, rule: { repository: '*', pattern: 'ci' } }],
      decidedAt: now,
    });

    expect(
      await decisions.since({
        workspaceId: foundingWorkspaceId,
        userId: user.userId,
        since: new Date(now.getTime() - 3 * day),
      }),
    ).toEqual([]);
    const [kept] = await decisions.since({
      workspaceId: foundingWorkspaceId,
      userId: user.userId,
      since: new Date(now.getTime() - 7 * day),
    });
    expect(kept?.rule).toEqual({ repository: 'acme-*', pattern: 'ci' });
    expect(kept?.decidedAt).toEqual(now);
  });
});
