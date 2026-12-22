import { expect, it } from 'vitest';

import {
  ArtifactFixtures,
  artifactPrincipals,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import type { ArtifactsDatabase } from '#src/artifacts/__tests__/support/artifacts-database.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

const own = artifactPrincipals.owner;
const other = artifactPrincipals.first;

/** Narrowing the library to the agent session of one of the person's tasks, against Postgres. */
export class ArtifactLibraryTaskCases {
  static define(database: () => ArtifactsDatabase): void {
    it('narrows to the session of one of the person’s tasks, and to nothing for another person’s task or one with no session', async () => {
      const tasks = await ArtifactLibraryTaskCases.tasks(database());
      await ArtifactLibraryTaskCases.accepted(database(), 1, {
        artifactId: ArtifactFixtures.ARTIFACT_ID,
        sessionId: 'session-1',
      });
      await ArtifactLibraryTaskCases.accepted(database(), 2, {
        artifactId: ArtifactFixtures.OTHER_ARTIFACT_ID,
        sessionId: 'session-2',
      });

      const { library } = database();
      const idsFor = async (taskId: string | undefined): Promise<string[]> => {
        const page = await library.list({
          ownerUserId: own,
          limit: 30,
          taskId,
        });
        return page.entries.map(({ history }) => history.artifact.id);
      };

      expect(await idsFor(tasks.mine)).toEqual([ArtifactFixtures.ARTIFACT_ID]);
      expect(await idsFor(tasks.foreign)).toEqual([]);
      expect(await idsFor(tasks.bare)).toEqual([]);
      expect(await idsFor(undefined)).toHaveLength(2);
    });
  }

  private static async accepted(
    database: ArtifactsDatabase,
    n: number,
    overrides: Parameters<typeof ArtifactFixtures.version>[1],
  ): Promise<void> {
    const versionId = ArtifactFixtures.envelope(n);
    await database.artifacts.recordVersion(
      ArtifactFixtures.version(versionId, overrides),
    );
    await database.artifacts.markAccepted({ versionId });
  }

  /** The person's chat that has a session, another person's chat on the same session, and the person's chat that has none yet. */
  private static async tasks(
    database: ArtifactsDatabase,
  ): Promise<{ mine: string; foreign: string; bare: string }> {
    const { orm } = database.database;
    const threads = await orm
      .insert(researchThreadTable)
      .values([
        { ownerUserId: own, title: 'Mine' },
        { ownerUserId: other, title: 'Theirs' },
      ])
      .returning({ id: researchThreadTable.id });
    const [mineThread, otherThread] = threads.map(({ id }) => id);

    const chat = {
      origin: 'new',
      benchName: 'desk',
      kind: 'chat',
      question: 'Hi',
    } as const;
    const rows = await orm
      .insert(taskTable)
      .values([
        {
          ...chat,
          threadId: mineThread ?? '',
          ownerUserId: own,
          sessionId: 'session-1',
        },
        {
          ...chat,
          threadId: otherThread ?? '',
          ownerUserId: other,
          sessionId: 'session-1',
        },
        { ...chat, threadId: mineThread ?? '', ownerUserId: own },
      ])
      .returning({ id: taskTable.id });

    const [mine, foreign, bare] = rows.map(({ id }) => id);
    return { mine: mine ?? '', foreign: foreign ?? '', bare: bare ?? '' };
  }
}
