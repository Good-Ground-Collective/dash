import { afterEach, expect, it } from 'vitest';

import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import type { BudgetedPickingRig } from '#src/review-picks/__tests__/support/budgeted-picking-rig.ts';
import type { HeldReruns } from '#src/review-picks/__tests__/support/held-reruns.ts';
import { ReviewPickRuntime } from '#src/review-picks/__tests__/support/review-pick-runtime.ts';
import type { ScriptedReviewPicking } from '#src/review-picks/__tests__/support/scripted-review-picking.ts';
import type { DepartableMembers } from '#src/workspaces/__tests__/support/departable-members.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const adaId = '00000000-0000-4000-8000-00000000000a';
const graceId = '00000000-0000-4000-8000-00000000000b';
const asAda = { userId: adaId, workspaceId: foundingWorkspaceId };
const asGrace = { userId: graceId, workspaceId: foundingWorkspaceId };

/** What the workflows under test were built over. */
export interface ReviewPickDepartureRig {
  picking: ScriptedReviewPicking;
  reruns: HeldReruns;
  members: DepartableMembers;
  budgeted: BudgetedPickingRig;
  heard: readonly LiveEvent[];
}

/** Shared reruns whose requesters leave the workspace while the run waits. */
export class ReviewPickDepartureCases {
  static define(rig: ReviewPickDepartureRig): void {
    afterEach(() => {
      rig.members.rejoin(asAda);
      rig.members.rejoin(asGrace);
    });

    ReviewPickDepartureCases.judgesForTheColleague(rig);
    ReviewPickDepartureCases.readsNothingOnceAllLeft(rig);
  }

  private static judgesForTheColleague(rig: ReviewPickDepartureRig): void {
    const { picking, reruns, members, heard } = rig;
    it('judges and settles as the colleague who joined, and tells only them', async () => {
      await reruns.holdBehindBlocker('PR_blocker_left');
      await reruns.ask('PR_starter_left', 'abc123', adaId);
      await reruns.ask('PR_starter_left', 'abc123', graceId);

      members.leave(asAda);
      picking.release();
      await ReviewPickRuntime.settled('PR_starter_left');

      expect(picking.judgedOf('PR_starter_left')).toMatchObject([
        { userId: graceId },
      ]);
      expect(
        picking.settled.filter(({ nodeId }) => nodeId === 'PR_starter_left'),
      ).toMatchObject([{ userId: graceId }]);
      expect(ReviewPickRuntime.eventsOf(heard, 'PR_starter_left')).toEqual([
        {
          type: 'review-picks.ready',
          audience: { kind: 'person', ...asGrace },
          data: { pullRequestNodeId: 'PR_starter_left', outcome: 'empty' },
        },
      ]);
    }, 30_000);
  }

  private static readsNothingOnceAllLeft(rig: ReviewPickDepartureRig): void {
    const { picking, reruns, members, budgeted, heard } = rig;
    it('reads no diff, makes no call and tells nobody once every requester has left', async () => {
      const blocked = budgeted.diffs.count;
      const called = budgeted.openai.requests.length;
      await reruns.holdBehindBlocker('PR_blocker_all_left');
      await reruns.ask('PR_budget_all_left', 'abc123', adaId);
      await reruns.ask('PR_budget_all_left', 'abc123', graceId);

      members.leave(asAda);
      members.leave(asGrace);
      picking.release();
      await ReviewPickRuntime.settled('PR_budget_all_left');

      expect(budgeted.diffs.count).toBe(blocked);
      expect(budgeted.openai.requests).toHaveLength(called);
      expect(ReviewPickRuntime.eventsOf(heard, 'PR_budget_all_left')).toEqual(
        [],
      );
    }, 30_000);
  }
}
