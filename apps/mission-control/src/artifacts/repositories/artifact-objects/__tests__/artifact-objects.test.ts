import { expect, it } from 'vitest';

import {
  ArtifactFixtures,
  artifactPrincipals,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import { ArtifactWorlds } from '#src/artifacts/__tests__/support/artifact-worlds.ts';
import { artifactObjectTable } from '#src/artifacts/repositories/artifact-objects/artifact-objects-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const stored = {
  principalId: artifactPrincipals.first,
  sha256: ArtifactFixtures.SHA,
  bytes: 1200,
  mediaType: 'text/html',
} as const;

const content = { ...stored, workspaceId: foundingWorkspaceId };

ArtifactWorlds.behaves('ArtifactObjects', {
  databaseName: 'dash_test_artifact_objects',
  cases: (world) => {
    it('has nothing until it is recorded', async () => {
      expect(await world().objects.has(content)).toBe(false);
    });

    it('finds the record of what is stored, and nothing else', async () => {
      const { objects } = world();
      expect(await objects.find(content)).toBeNull();

      const recorded = await objects.record(content);

      expect(await objects.find(content)).toEqual(recorded);
      expect(
        await objects.find({
          ...content,
          principalId: artifactPrincipals.second,
        }),
      ).toBeNull();
    });

    it("records a principal's content under its own key", async () => {
      const recorded = await world().objects.record(content);

      expect(recorded).toEqual({
        ...stored,
        objectKey: `${artifactPrincipals.first}/${ArtifactFixtures.SHA}`,
      });
      expect(await world().objects.has(content)).toBe(true);
    });

    it('keeps the first record when the content is recorded again', async () => {
      const { objects } = world();
      await objects.record(content);

      const again = await objects.record({ ...content, bytes: 99 });

      expect(again.bytes).toBe(1200);
    });

    it('keeps each principal its own copy of the same content', async () => {
      const { objects } = world();
      await objects.record(content);

      expect(
        await objects.has({
          ...content,
          principalId: artifactPrincipals.second,
        }),
      ).toBe(false);
      const other = await objects.record({
        ...content,
        principalId: artifactPrincipals.second,
      });
      expect(other.objectKey).toBe(
        `${artifactPrincipals.second}/${ArtifactFixtures.SHA}`,
      );
    });
  },
  databaseCases: (database) => {
    it("deletes only the deleted principal's content", async () => {
      const { objects } = database();
      await objects.record(content);
      await objects.record({
        ...content,
        principalId: artifactPrincipals.second,
      });

      await database().deletePrincipal(artifactPrincipals.first);

      expect(await objects.has(content)).toBe(false);
      expect(
        await objects.has({
          ...content,
          principalId: artifactPrincipals.second,
        }),
      ).toBe(true);
      expect(
        await database().database.system.select().from(artifactObjectTable),
      ).toHaveLength(1);
    });
  },
});
