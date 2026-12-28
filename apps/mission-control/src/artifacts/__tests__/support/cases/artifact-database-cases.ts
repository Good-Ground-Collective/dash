import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';

import {
  ArtifactFixtures,
  artifactPrincipals,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import type { ArtifactsDatabase } from '#src/artifacts/__tests__/support/artifacts-database.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { envelope, version } = ArtifactFixtures;

/** What only Postgres enforces: cascades, set null, checks and races. */
export class ArtifactDatabaseCases {
  static define(database: () => ArtifactsDatabase): void {
    ArtifactDatabaseCases.group1(database);
    ArtifactDatabaseCases.group2(database);
  }

  private static group1(database: () => ArtifactsDatabase): void {
    it("deletes an artifact and its versions with the principal's account", async () => {
      const { artifacts, database: db } = database();
      await artifacts.recordVersion(version(envelope(1)));

      await database().deletePrincipal(artifactPrincipals.first);

      expect(await db.system.select().from(artifactTable)).toEqual([]);
      expect(await db.system.select().from(artifactVersionTable)).toEqual([]);
    });
    it('detaches a deleted question and keeps the artifact', async () => {
      const questionId = await database().question();
      await database().artifacts.recordVersion(version(envelope(1)));
      await database().artifacts.linkQuestion({
        workspaceId: foundingWorkspaceId,
        principalId: artifactPrincipals.first,
        artifactIds: [ArtifactFixtures.ARTIFACT_ID],
        questionId,
      });

      await database().deleteQuestion(questionId);

      expect(
        await database().artifacts.find({
          artifactId: ArtifactFixtures.ARTIFACT_ID,
        }),
      ).not.toBeNull();
      expect(
        await database().artifacts.questionIdsOf({
          artifactId: ArtifactFixtures.ARTIFACT_ID,
        }),
      ).toEqual([]);
    });
    it('refuses a status outside the three', async () => {
      await database().artifacts.recordVersion(version(envelope(1)));
      // SAFETY: the test writes a status outside the type on purpose, to reach the CHECK constraint.
      const outside = 'approved' as 'accepted';

      await expect(
        database()
          .database.system.update(artifactVersionTable)
          .set({ status: outside })
          .where(eq(artifactVersionTable.id, envelope(1))),
      ).rejects.toThrow();
    });
    it('records exactly one version when two envelopes race for it', async () => {
      const { artifacts } = database();

      const results = await Promise.all([
        artifacts.recordVersion(version(envelope(1))),
        artifacts.recordVersion(version(envelope(2))),
      ]);

      expect(results.map((result) => result.outcome).sort()).toEqual([
        'conflict',
        'recorded',
      ]);
    });
  }

  private static group2(database: () => ArtifactsDatabase): void {
    it('leaves no artifact of the loser when two new artifacts race for one envelope', async () => {
      const { artifacts } = database();
      const first = ArtifactFixtures.ARTIFACT_ID;
      const second = ArtifactFixtures.OTHER_ARTIFACT_ID;

      const results = await Promise.all([
        artifacts.recordVersion(version(envelope(1), { artifactId: first })),
        artifacts.recordVersion(version(envelope(1), { artifactId: second })),
      ]);

      expect(results.map((result) => result.outcome).sort()).toEqual([
        'conflict',
        'recorded',
      ]);
      const loserId = results[0].outcome === 'recorded' ? second : first;
      expect(await artifacts.find({ artifactId: loserId })).toBeNull();
      expect(await artifacts.versions({ artifactId: loserId })).toEqual([]);
    });
  }
}
