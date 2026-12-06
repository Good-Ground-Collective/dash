import { expect, it } from 'vitest';

import {
  ArtifactFixtures,
  type ArtifactWorld,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import { RenderFixtures } from '#src/artifacts/__tests__/support/render-fixtures.ts';

const { envelope } = ArtifactFixtures;

const day = 24 * 60 * 60 * 1000;

/** Failing renders no renderer came for. Run in the same scope as `ArtifactRenderCases`, whose setup records the version they render. */
export class ArtifactRenderExpiryCases {
  static define(world: () => ArtifactWorld): void {
    it('fails a pending render nobody holds that was queued before the cutoff', async () => {
      await world().renders.queue(RenderFixtures.target('a'));

      const failed = await world().renders.failUnclaimed({
        createdBefore: new Date(Date.now() + day),
        failure: 'No renderer took it in time.',
      });

      expect(failed).toMatchObject([
        {
          versionId: envelope(1),
          status: 'failed',
          failure: 'No renderer took it in time.',
        },
      ]);
    });
    it('leaves a render queued after the cutoff alone', async () => {
      await world().renders.queue(RenderFixtures.target('a'));

      const failed = await world().renders.failUnclaimed({
        createdBefore: new Date(Date.now() - day),
        failure: 'x',
      });

      expect(failed).toEqual([]);
      expect(
        await world().renders.forVersion({ versionId: envelope(1) }),
      ).toMatchObject([{ status: 'pending' }]);
    });
    it('leaves a claimed render to the claim rules, however old it is', async () => {
      await world().renders.queue(RenderFixtures.target('a'));
      await world().renders.claim({
        claimedAt: RenderFixtures.later(0),
        staleBefore: RenderFixtures.later(-2),
        maxAttempts: RenderFixtures.MAX_ATTEMPTS,
      });

      const failed = await world().renders.failUnclaimed({
        createdBefore: new Date(Date.now() + day),
        failure: 'x',
      });

      expect(failed).toEqual([]);
    });
    it('leaves a render that has ended alone', async () => {
      await world().renders.queue(RenderFixtures.target('a'));
      await world().renders.fail({
        ...RenderFixtures.target('a'),
        failure: 'It threw.',
      });

      expect(
        await world().renders.failUnclaimed({
          createdBefore: new Date(Date.now() + day),
          failure: 'x',
        }),
      ).toEqual([]);
    });
  }
}
