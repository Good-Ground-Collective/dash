import { beforeEach, expect, it } from 'vitest';

import {
  ArtifactFixtures,
  type ArtifactWorld,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import { RenderFixtures } from '#src/artifacts/__tests__/support/render-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { envelope, version } = ArtifactFixtures;

/** Queueing, claiming and ending renders. */
export class ArtifactRenderCases {
  static define(world: () => ArtifactWorld): void {
    beforeEach(async () => {
      await world().artifacts.recordVersion(version(envelope(1)));
    });
    ArtifactRenderCases.group1(world);
    ArtifactRenderCases.group2(world);
    ArtifactRenderCases.group3(world);
    ArtifactRenderCases.group4(world);
  }

  private static group1(world: () => ArtifactWorld): void {
    it('queues a pending render', async () => {
      const queued = await world().renders.queue(RenderFixtures.asked('a'));

      expect(queued).toEqual({
        outcome: 'queued',
        render: {
          ...RenderFixtures.target('a'),
          status: 'pending',
          overflowPx: null,
          failure: null,
          thumbnailSha256: null,
          id: expect.any(String),
          attempts: 0,
          claimId: null,
        },
      });
    });
    it('leaves a render already queued as it is', async () => {
      await world().renders.queue(RenderFixtures.asked('a'));
      await world().renders.complete({
        ...RenderFixtures.target('a'),
        overflowPx: 0,
        thumbnailSha256: null,
      });

      const again = await world().renders.queue(RenderFixtures.asked('a'));

      expect(again).toMatchObject({
        outcome: 'exists',
        render: { status: 'ok' },
      });
    });
    it('queues a render for a version that is not there as a typed result', async () => {
      expect(
        await world().renders.queue({
          workspaceId: foundingWorkspaceId,
          ...RenderFixtures.target('a'),
          versionId: envelope(9),
        }),
      ).toEqual({ outcome: 'versionNotFound' });
    });
  }

  private static group2(world: () => ArtifactWorld): void {
    it('claims the oldest pending render and does not hand it out twice', async () => {
      await world().renders.queue(RenderFixtures.asked('a'));
      await world().renders.queue(RenderFixtures.asked('b'));

      const first = await world().renders.claim({
        claimedAt: RenderFixtures.NOON,
        staleBefore: RenderFixtures.later(-10),
        maxAttempts: RenderFixtures.MAX_ATTEMPTS,
      });
      const second = await world().renders.claim({
        claimedAt: RenderFixtures.NOON,
        staleBefore: RenderFixtures.later(-10),
        maxAttempts: RenderFixtures.MAX_ATTEMPTS,
      });
      const third = await world().renders.claim({
        claimedAt: RenderFixtures.NOON,
        staleBefore: RenderFixtures.later(-10),
        maxAttempts: RenderFixtures.MAX_ATTEMPTS,
      });

      expect(first?.variantKey).toBe('a');
      expect(second?.variantKey).toBe('b');
      expect(third).toBeNull();
    });
    it('hands a render out again once its claim is stale', async () => {
      await world().renders.queue(RenderFixtures.asked('a'));
      await world().renders.claim({
        claimedAt: RenderFixtures.NOON,
        staleBefore: RenderFixtures.later(-10),
        maxAttempts: RenderFixtures.MAX_ATTEMPTS,
      });

      const retaken = await world().renders.claim({
        claimedAt: RenderFixtures.later(30),
        staleBefore: RenderFixtures.later(20),
        maxAttempts: RenderFixtures.MAX_ATTEMPTS,
      });

      expect(retaken?.variantKey).toBe('a');
    });
    it('does not claim a render that has ended', async () => {
      await world().renders.queue(RenderFixtures.asked('a'));
      await world().renders.fail({
        ...RenderFixtures.target('a'),
        failure: 'No browser',
      });

      expect(
        await world().renders.claim({
          claimedAt: RenderFixtures.later(60),
          staleBefore: RenderFixtures.later(50),
          maxAttempts: RenderFixtures.MAX_ATTEMPTS,
        }),
      ).toBeNull();
    });
  }

  private static group3(world: () => ArtifactWorld): void {
    it('completes a pending render with what was measured', async () => {
      await world().renders.queue(RenderFixtures.asked('a', 'wide'));

      const ended = await world().renders.complete({
        ...RenderFixtures.target('a', 'wide'),
        overflowPx: 12,
        thumbnailSha256: ArtifactFixtures.OTHER_SHA,
      });

      expect(ended).toMatchObject({
        outcome: 'ended',
        render: {
          status: 'ok',
          overflowPx: 12,
          thumbnailSha256: ArtifactFixtures.OTHER_SHA,
        },
      });
    });
    it('fails a pending render with the reason', async () => {
      await world().renders.queue(RenderFixtures.asked('a'));

      const ended = await world().renders.fail({
        ...RenderFixtures.target('a'),
        failure: 'The page never loaded',
      });

      expect(ended).toMatchObject({
        outcome: 'ended',
        render: { status: 'failed', failure: 'The page never loaded' },
      });
    });
  }

  private static group4(world: () => ArtifactWorld): void {
    it('leaves an ended render as it is', async () => {
      await world().renders.queue(RenderFixtures.asked('a'));
      await world().renders.fail({
        ...RenderFixtures.target('a'),
        failure: 'First',
      });

      const completed = await world().renders.complete({
        ...RenderFixtures.target('a'),
        overflowPx: 0,
        thumbnailSha256: null,
      });
      const failedAgain = await world().renders.fail({
        ...RenderFixtures.target('a'),
        failure: 'Second',
      });

      expect(completed).toMatchObject({
        outcome: 'alreadySettled',
        render: { status: 'failed', failure: 'First' },
      });
      expect(failedAgain).toMatchObject({
        outcome: 'alreadySettled',
        render: { failure: 'First' },
      });
    });
    it('reports a render that was never queued', async () => {
      expect(
        await world().renders.complete({
          ...RenderFixtures.target('zzz'),
          overflowPx: 0,
          thumbnailSha256: null,
        }),
      ).toEqual({ outcome: 'notFound' });
      expect(
        await world().renders.fail({
          ...RenderFixtures.target('zzz'),
          failure: 'x',
        }),
      ).toEqual({ outcome: 'notFound' });
    });
    it("lists a version's renders by variant then width", async () => {
      await world().renders.queue(RenderFixtures.asked('b', 'wide'));
      await world().renders.queue(RenderFixtures.asked('a', 'wide'));
      await world().renders.queue(RenderFixtures.asked('a', 'compact'));

      const listed = await world().renders.forVersion({
        versionId: envelope(1),
      });

      expect(
        listed.map((render) => `${render.variantKey}/${render.width}`),
      ).toEqual(['a/compact', 'a/wide', 'b/wide']);
    });
  }
}
