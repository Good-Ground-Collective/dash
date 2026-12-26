import type { Activity } from '@dash/integrations-core';
import { vi } from 'vitest';

import {
  adaId,
  GithubFeedFixtures,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubFeedHarness } from '#src/github-feed/__tests__/support/github-feed-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Ada's reads of her organisation, with her rules, as the scheduled reconcile makes them. */
export class AdaReads {
  static async harness(
    rules: { repository: string; pattern: string }[],
  ): Promise<GithubFeedHarness> {
    const harness = await new GithubFeedHarness().link({
      userId: adaId,
      login: 'ada',
    });
    harness.records.add(GithubFeedFixtures.target());
    for (const rule of rules) {
      await harness.watchedChecks.addRule({ userId: adaId, ...rule });
    }
    return harness;
  }

  static async read(
    harness: GithubFeedHarness,
    activity: Partial<Activity> = {},
  ): Promise<void> {
    harness.feed.activity = { ...GithubFeedFixtures.activity(), ...activity };
    vi.setSystemTime(new Date(Date.now() + 15 * 60_000));
    await harness.module.reconcile.syncConnection({ connectionId: ownedId });
  }

  static daysLater(days: number): void {
    vi.setSystemTime(new Date(Date.now() + days * 86_400_000));
  }

  static async open(harness: GithubFeedHarness) {
    const open = await harness.needsYou.listOpen({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
    });
    return open.flatMap((item) => (item.kind === 'major_break' ? [item] : []));
  }

  static passing(workflow: string): Partial<Activity> {
    const [branch] = GithubFeedFixtures.checkReads().defaultBranches;
    return {
      failedRuns: [],
      defaultBranches: branch
        ? [{ ...branch, passedWorkflows: [workflow] }]
        : [],
    };
  }
}
