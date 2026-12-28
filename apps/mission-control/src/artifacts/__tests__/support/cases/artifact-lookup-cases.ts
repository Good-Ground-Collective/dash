import { expect, it } from 'vitest';

import {
  ArtifactFixtures,
  type ArtifactWorld,
  artifactPrincipals,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { envelope, version } = ArtifactFixtures;

/** Refusing what does not belong, and finding what does. */
export class ArtifactLookupCases {
  static define(world: () => ArtifactWorld): void {
    ArtifactLookupCases.group1(world);
    ArtifactLookupCases.group2(world);
    ArtifactLookupCases.group3(world);
  }

  private static group1(world: () => ArtifactWorld): void {
    it('reports a conflict when another envelope holds the version', async () => {
      const { artifacts } = world();
      await artifacts.recordVersion(version(envelope(1)));

      const rival = await artifacts.recordVersion(version(envelope(2)));

      expect(rival).toEqual({ outcome: 'conflict' });
    });
    it('reports a conflict when an envelope is reused for another version', async () => {
      const { artifacts } = world();
      await artifacts.recordVersion(version(envelope(1)));

      const reused = await artifacts.recordVersion(
        version(envelope(1), { version: 2 }),
      );

      expect(reused).toEqual({ outcome: 'conflict' });
    });
    it("refuses to add a version to another principal's artifact", async () => {
      const { artifacts } = world();
      await artifacts.recordVersion(version(envelope(1)));

      const intruder = await artifacts.recordVersion(
        version(envelope(2), {
          principalId: artifactPrincipals.second,
          version: 2,
        }),
      );

      expect(intruder).toEqual({ outcome: 'foreignArtifact' });
      expect(
        await artifacts.versions({ artifactId: ArtifactFixtures.ARTIFACT_ID }),
      ).toHaveLength(1);
    });
  }

  private static group2(world: () => ArtifactWorld): void {
    it('finds an artifact for anyone, and for the principal that reported it', async () => {
      const { artifacts } = world();
      await artifacts.recordVersion(version(envelope(1)));

      expect(
        (await artifacts.find({ artifactId: ArtifactFixtures.ARTIFACT_ID }))
          ?.principalId,
      ).toBe(artifactPrincipals.first);
      expect(
        await artifacts.findForPrincipal({
          workspaceId: foundingWorkspaceId,
          principalId: artifactPrincipals.first,
          artifactId: ArtifactFixtures.ARTIFACT_ID,
        }),
      ).not.toBeNull();
      expect(
        await artifacts.findForPrincipal({
          workspaceId: foundingWorkspaceId,
          principalId: artifactPrincipals.second,
          artifactId: ArtifactFixtures.ARTIFACT_ID,
        }),
      ).toBeNull();
      expect(
        await artifacts.find({
          artifactId: ArtifactFixtures.OTHER_ARTIFACT_ID,
        }),
      ).toBeNull();
    });
    it('has no latest version for an unknown artifact', async () => {
      expect(
        await world().artifacts.latest({
          artifactId: ArtifactFixtures.OTHER_ARTIFACT_ID,
        }),
      ).toBeNull();
    });
  }

  private static group3(world: () => ArtifactWorld): void {
    it('lists the artifacts made for a question', async () => {
      const { artifacts } = world();
      const questionId = await world().question();
      const otherQuestionId = await world().question();
      await artifacts.recordVersion(version(envelope(1)));
      await artifacts.recordVersion(
        version(envelope(2), {
          artifactId: ArtifactFixtures.OTHER_ARTIFACT_ID,
        }),
      );
      for (const [artifactId, linked] of [
        [ArtifactFixtures.ARTIFACT_ID, questionId],
        [ArtifactFixtures.OTHER_ARTIFACT_ID, otherQuestionId],
      ] as const) {
        await artifacts.linkQuestion({
          workspaceId: foundingWorkspaceId,
          principalId: artifactPrincipals.first,
          artifactIds: [artifactId],
          questionId: linked,
        });
      }

      const found = await artifacts.forQuestion({ questionId });

      expect(found.map((artifact) => artifact.id)).toEqual([
        ArtifactFixtures.ARTIFACT_ID,
      ]);
    });
  }
}
