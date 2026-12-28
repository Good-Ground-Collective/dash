import { expect, it } from 'vitest';

import {
  ArtifactFixtures,
  type ArtifactWorld,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import { RenderFixtures } from '#src/artifacts/__tests__/support/render-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { envelope } = ArtifactFixtures;

/** Claim attempts, releasing, giving up, and renders recorded without a renderer. Run in the same scope as `ArtifactRenderCases`, whose setup records the version they render. */
export class ArtifactRenderAttemptCases {
  static define(world: () => ArtifactWorld): void {
    ArtifactRenderAttemptCases.group1(world);
    ArtifactRenderAttemptCases.group2(world);
    ArtifactRenderAttemptCases.group3(world);
  }

  private static claimAt(minutes: number) {
    return {
      claimedAt: RenderFixtures.later(minutes),
      staleBefore: RenderFixtures.later(minutes - 2),
      maxAttempts: RenderFixtures.MAX_ATTEMPTS,
    };
  }

  private static group1(world: () => ArtifactWorld): void {
    const { claimAt } = ArtifactRenderAttemptCases;

    it('counts each claim as an attempt', async () => {
      await world().renders.queue(RenderFixtures.asked('a'));

      const first = await world().renders.claim(claimAt(0));
      const second = await world().renders.claim(claimAt(3));

      expect([first?.attempts, second?.attempts]).toEqual([1, 2]);
    });
    it('stops handing a render out once it was claimed as often as allowed', async () => {
      await world().renders.queue(RenderFixtures.asked('a'));
      await world().renders.claim(claimAt(0));
      await world().renders.claim(claimAt(3));
      await world().renders.claim(claimAt(6));

      expect(await world().renders.claim(claimAt(9))).toBeNull();
    });
    it('hands a released render out at once, without waiting for its claim to go stale', async () => {
      await world().renders.queue(RenderFixtures.asked('a'));
      const claimed = await world().renders.claim(claimAt(0));
      if (claimed === null) {
        throw new Error('There is a render to claim');
      }

      const released = await world().renders.release({
        claimId: claimed.claimId ?? '',
      });
      const retaken = await world().renders.claim(claimAt(0));

      expect(released).toMatchObject({ status: 'pending', attempts: 1 });
      expect(released).toMatchObject({ claimId: null });
      expect(retaken).toMatchObject({ id: claimed.id, attempts: 2 });
    });
    it('releases nothing that has ended', async () => {
      await world().renders.queue(RenderFixtures.asked('a'));
      const claimed = await world().renders.claim(claimAt(0));
      await world().renders.fail({
        ...RenderFixtures.target('a'),
        failure: 'x',
      });

      expect(
        await world().renders.release({ claimId: claimed?.claimId ?? '' }),
      ).toBeNull();
    });
  }

  private static group2(world: () => ArtifactWorld): void {
    const { claimAt } = ArtifactRenderAttemptCases;

    it('gives each claim a new claim id and finds the render by the current one', async () => {
      await world().renders.queue(RenderFixtures.asked('a'));
      const first = await world().renders.claim(claimAt(0));
      const second = await world().renders.claim(claimAt(3));

      expect(first?.claimId).toEqual(expect.any(String));
      expect(second?.claimId).toEqual(expect.any(String));
      expect(second?.claimId).not.toBe(first?.claimId);
      expect(
        await world().renders.findByClaim({ claimId: second?.claimId ?? '' }),
      ).toEqual(second);
      expect(
        await world().renders.findByClaim({ claimId: first?.claimId ?? '' }),
      ).toBeNull();
      expect(
        await world().renders.findByClaim({
          claimId: '00000000-0000-4000-8000-00000000dead',
        }),
      ).toBeNull();
    });
    it('changes nothing when a claim that was replaced completes, fails or releases the render', async () => {
      await world().renders.queue(RenderFixtures.asked('a'));
      const first = await world().renders.claim(claimAt(0));
      const second = await world().renders.claim(claimAt(3));
      const stale = first?.claimId ?? '';

      const completed = await world().renders.complete({
        ...RenderFixtures.target('a'),
        claimId: stale,
        overflowPx: 0,
        thumbnailSha256: null,
      });
      const failed = await world().renders.fail({
        ...RenderFixtures.target('a'),
        claimId: stale,
        failure: 'x',
      });
      const released = await world().renders.release({ claimId: stale });

      expect([completed, failed, released]).toEqual([
        { outcome: 'notFound' },
        { outcome: 'notFound' },
        null,
      ]);
      expect(
        await world().renders.forVersion({ versionId: envelope(1) }),
      ).toEqual([second]);
      expect(
        await world().renders.complete({
          ...RenderFixtures.target('a'),
          claimId: second?.claimId ?? '',
          overflowPx: 0,
          thumbnailSha256: null,
        }),
      ).toMatchObject({ outcome: 'ended', render: { status: 'ok' } });
    });
  }

  private static group3(world: () => ArtifactWorld): void {
    const { claimAt } = ArtifactRenderAttemptCases;

    it('fails the renders that went quiet on their last attempt and leaves the rest', async () => {
      await world().renders.queue(RenderFixtures.asked('a'));
      await world().renders.queue(RenderFixtures.asked('b'));
      await world().renders.claim(claimAt(0));
      await world().renders.claim(claimAt(0));
      await world().renders.claim(claimAt(3));
      await world().renders.claim(claimAt(6));

      const failed = await world().renders.failExhausted({
        staleBefore: RenderFixtures.later(8),
        maxAttempts: RenderFixtures.MAX_ATTEMPTS,
        failure: 'The renderer did not finish it.',
      });

      expect(failed.map(({ variantKey }) => variantKey)).toEqual(['a']);
      expect(failed[0]).toMatchObject({
        status: 'failed',
        failure: 'The renderer did not finish it.',
      });
      expect(
        (await world().renders.forVersion({ versionId: envelope(1) })).map(
          ({ variantKey, status }) => `${variantKey}:${status}`,
        ),
      ).toEqual(['a:failed', 'b:pending']);
    });
    it('records a render finished without a renderer, and leaves it as it is when it exists', async () => {
      const recorded = await world().renders.recordRendered({
        workspaceId: foundingWorkspaceId,
        ...RenderFixtures.target('a'),
        overflowPx: 0,
        thumbnailSha256: ArtifactFixtures.OTHER_SHA,
      });
      const again = await world().renders.recordRendered({
        workspaceId: foundingWorkspaceId,
        ...RenderFixtures.target('a'),
        overflowPx: 40,
        thumbnailSha256: null,
      });

      expect(recorded).toMatchObject({
        outcome: 'queued',
        render: {
          status: 'ok',
          overflowPx: 0,
          thumbnailSha256: ArtifactFixtures.OTHER_SHA,
        },
      });
      expect(again).toMatchObject({
        outcome: 'exists',
        render: { overflowPx: 0 },
      });
      expect(await world().renders.claim(claimAt(0))).toBeNull();
    });
  }
}
