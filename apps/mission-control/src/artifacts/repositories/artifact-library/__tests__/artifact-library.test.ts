import { expect, it } from 'vitest';
import { sql } from 'drizzle-orm';

import { ArtifactLibraryCases } from '#src/artifacts/__tests__/support/cases/library/artifact-library-cases.ts';
import { ArtifactFixtures } from '#src/artifacts/__tests__/support/artifact-world.ts';
import { ArtifactLibraryTaskCases } from '#src/artifacts/__tests__/support/cases/library/artifact-library-task-cases.ts';
import { ArtifactLibraryWorkspaceCases } from '#src/artifacts/__tests__/support/cases/library/artifact-library-workspace-cases.ts';
import { ArtifactWorlds } from '#src/artifacts/__tests__/support/artifact-worlds.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

ArtifactWorlds.behaves('Artifact library', {
  databaseName: 'dash_test_artifact_library',
  cases: (world) => {
    ArtifactLibraryCases.define(world);
    ArtifactLibraryWorkspaceCases.define(world);
  },
  databaseCases: (database) => {
    ArtifactLibraryTaskCases.define(database);

    it('pages through artifacts reported within the same millisecond, told apart by microseconds', async () => {
      const { artifacts, library } = database();
      const times = new Map([
        [ArtifactFixtures.ARTIFACT_ID, '2026-02-01T10:00:00.000100Z'],
        [ArtifactFixtures.OTHER_ARTIFACT_ID, '2026-02-01T10:00:00.000200Z'],
      ]);
      let n = 1;
      for (const [artifactId, at] of times) {
        const versionId = ArtifactFixtures.envelope(n);
        await artifacts.recordVersion(
          ArtifactFixtures.version(versionId, { artifactId }),
        );
        await artifacts.markAccepted({ versionId });
        await database().database.system.execute(
          sql`update artifact_version set created_at = ${at}::timestamptz where id = ${versionId}`,
        );
        n += 1;
      }

      const visited: string[] = [];
      let before;
      for (let pages = 0; pages < 4; pages += 1) {
        const page = await library.list({
          workspaceId: foundingWorkspaceId,
          limit: 1,
          before,
        });
        visited.push(...page.entries.map(({ history }) => history.artifact.id));
        if (page.next === null) {
          break;
        }
        before = page.next;
      }

      expect(visited).toEqual([
        ArtifactFixtures.OTHER_ARTIFACT_ID,
        ArtifactFixtures.ARTIFACT_ID,
      ]);
    });
  },
});
