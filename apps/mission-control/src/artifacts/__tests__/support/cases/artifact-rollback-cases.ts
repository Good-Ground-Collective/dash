import { expect, it } from 'vitest';

import {
  ArtifactFixtures,
  type ArtifactWorld,
} from '#src/artifacts/__tests__/support/artifact-world.ts';

const { envelope, version } = ArtifactFixtures;
const artifactId = ArtifactFixtures.ARTIFACT_ID;
const otherArtifactId = ArtifactFixtures.OTHER_ARTIFACT_ID;

/** A version that is not recorded leaves no artifact behind. */
export class ArtifactRollbackCases {
  static define(world: () => ArtifactWorld): void {
    ArtifactRollbackCases.heldEnvelopes(world);
  }

  private static heldEnvelopes(world: () => ArtifactWorld): void {
    it('answers conflict and creates no artifact when the envelope is held by another artifact', async () => {
      const { artifacts } = world();
      await artifacts.recordVersion(version(envelope(1)));

      const result = await artifacts.recordVersion(
        version(envelope(1), { artifactId: otherArtifactId }),
      );

      expect(result).toEqual({ outcome: 'conflict' });
      expect(await artifacts.find({ artifactId: otherArtifactId })).toBeNull();
      expect(await artifacts.find({ artifactId })).toMatchObject({
        title: 'Login screen',
      });
    });
  }
}
