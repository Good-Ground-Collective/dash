import { randomUUID } from 'node:crypto';

import { expect, it } from 'vitest';

import {
  ArtifactFixtures,
  artifactPrincipals,
  type ArtifactWorld,
  otherArtifactWorkspaceId,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { envelope, version } = ArtifactFixtures;
const workspaceId = foundingWorkspaceId;
const reader = artifactPrincipals.owner;
const first = ArtifactFixtures.ARTIFACT_ID;
const second = ArtifactFixtures.OTHER_ARTIFACT_ID;

/** Which workspace's members the library answers, and what each of them is given. */
export class ArtifactLibraryWorkspaceCases {
  static define(world: () => ArtifactWorld): void {
    ArtifactLibraryWorkspaceCases.listing(world);
    ArtifactLibraryWorkspaceCases.reading(world);
  }

  private static async record(
    world: ArtifactWorld,
    n: number,
    overrides: Parameters<typeof version>[1] = {},
  ): Promise<void> {
    await world.artifacts.recordVersion(version(envelope(n), overrides));
  }

  private static async accept(
    world: ArtifactWorld,
    n: number,
    overrides: Parameters<typeof version>[1] = {},
  ): Promise<void> {
    await ArtifactLibraryWorkspaceCases.record(world, n, overrides);
    await world.artifacts.markAccepted({ versionId: envelope(n) });
  }

  private static async idsIn(
    world: ArtifactWorld,
    inWorkspace: string,
  ): Promise<string[]> {
    const page = await world.library.list({
      workspaceId: inWorkspace,
      limit: 100,
    });
    return page.entries.map(({ history }) => history.artifact.id);
  }

  private static listing(world: () => ArtifactWorld): void {
    it('lists only the artifacts of the workspace', async () => {
      await ArtifactLibraryWorkspaceCases.accept(world(), 1, {
        artifactId: first,
      });
      await ArtifactLibraryWorkspaceCases.accept(world(), 2, {
        artifactId: second,
        workspaceId: otherArtifactWorkspaceId,
      });

      const own = await ArtifactLibraryWorkspaceCases.idsIn(
        world(),
        workspaceId,
      );
      const other = await ArtifactLibraryWorkspaceCases.idsIn(
        world(),
        otherArtifactWorkspaceId,
      );

      expect(own).toEqual([first]);
      expect(other).toEqual([second]);
    });

    it('keeps an artifact in the workspace it was first recorded in', async () => {
      await ArtifactLibraryWorkspaceCases.accept(world(), 1, {
        artifactId: first,
      });
      await ArtifactLibraryWorkspaceCases.accept(world(), 2, {
        artifactId: first,
        version: 2,
        workspaceId: otherArtifactWorkspaceId,
      });

      const own = await ArtifactLibraryWorkspaceCases.idsIn(
        world(),
        workspaceId,
      );
      const other = await ArtifactLibraryWorkspaceCases.idsIn(
        world(),
        otherArtifactWorkspaceId,
      );

      expect(own).toEqual([first]);
      expect(other).toEqual([]);
    });
  }

  private static reading(world: () => ArtifactWorld): void {
    it('gives a member who does not own the asking account no open question', async () => {
      await ArtifactLibraryWorkspaceCases.accept(world(), 1);
      const questionId = await world().question();
      await world().artifacts.linkQuestion({
        principalId: artifactPrincipals.first,
        artifactIds: [first],
        questionId,
      });

      const found = await world().library.find({
        workspaceId,
        readerUserId: artifactPrincipals.colleague,
        artifactId: first,
      });

      expect(found).toMatchObject({
        openQuestionId: null,
        history: { artifact: { id: first } },
      });
    });

    it('finds nothing for an artifact of another workspace, a missing one or one with no accepted version', async () => {
      await ArtifactLibraryWorkspaceCases.accept(world(), 1, {
        artifactId: first,
      });
      await ArtifactLibraryWorkspaceCases.record(world(), 2, {
        artifactId: second,
      });

      const elsewhere = await world().library.find({
        workspaceId: otherArtifactWorkspaceId,
        readerUserId: reader,
        artifactId: first,
      });
      const missing = await world().library.find({
        workspaceId,
        readerUserId: reader,
        artifactId: randomUUID(),
      });
      const unaccepted = await world().library.find({
        workspaceId,
        readerUserId: reader,
        artifactId: second,
      });

      expect([elsewhere, missing, unaccepted]).toEqual([null, null, null]);
    });
  }
}
