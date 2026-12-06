import { randomUUID } from 'node:crypto';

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
    ArtifactRollbackCases.unknownQuestions(world);
    ArtifactRollbackCases.heldEnvelopes(world);
  }

  private static unknownQuestions(world: () => ArtifactWorld): void {
    it('answers unknownQuestion for a first version naming no question, leaving nothing', async () => {
      const { artifacts } = world();

      const result = await artifacts.recordVersion(
        version(envelope(1), { questionId: randomUUID() }),
      );

      expect(result).toEqual({ outcome: 'unknownQuestion' });
      expect(await artifacts.find({ artifactId })).toBeNull();
      expect(await artifacts.versions({ artifactId })).toEqual([]);
    });
    it('answers unknownQuestion for a later version naming no question, keeping the artifact as it was', async () => {
      const { artifacts } = world();
      await artifacts.recordVersion(version(envelope(1)));

      const result = await artifacts.recordVersion(
        version(envelope(2), { version: 2, questionId: randomUUID() }),
      );

      expect(result).toEqual({ outcome: 'unknownQuestion' });
      expect(await artifacts.find({ artifactId })).toMatchObject({
        latestVersion: 1,
      });
      expect(await artifacts.versions({ artifactId })).toHaveLength(1);
    });
    it('still records a version naming a known question', async () => {
      const { artifacts } = world();
      const questionId = await world().question();

      const result = await artifacts.recordVersion(
        version(envelope(1), { questionId }),
      );

      expect(result.outcome).toBe('recorded');
      expect(
        (await artifacts.forQuestion({ questionId })).map(({ id }) => id),
      ).toEqual([artifactId]);
    });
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
