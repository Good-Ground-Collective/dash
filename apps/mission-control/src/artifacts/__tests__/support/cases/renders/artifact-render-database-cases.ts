import { expect, it } from 'vitest';

import { ArtifactFixtures } from '#src/artifacts/__tests__/support/artifact-world.ts';
import type { ArtifactsDatabase } from '#src/artifacts/__tests__/support/artifacts-database.ts';
import { RenderFixtures } from '#src/artifacts/__tests__/support/render-fixtures.ts';
import { artifactRenderTable } from '#src/artifacts/repositories/artifact-renders/artifact-renders-table.ts';

const { envelope, version } = ArtifactFixtures;

/** What only Postgres enforces about renders. */
export class ArtifactRenderDatabaseCases {
  static define(database: () => ArtifactsDatabase): void {
    ArtifactRenderDatabaseCases.group1(database);
  }

  private static group1(database: () => ArtifactsDatabase): void {
    it('deletes renders with their version', async () => {
      await database().artifacts.recordVersion(version(envelope(1)));
      await database().renders.queue(RenderFixtures.asked('a'));

      await database().deletePrincipal(
        (await database().artifacts.find({
          artifactId: ArtifactFixtures.ARTIFACT_ID,
        }))!.principalId,
      );

      expect(
        await database().database.system.select().from(artifactRenderTable),
      ).toEqual([]);
    });
  }
}
