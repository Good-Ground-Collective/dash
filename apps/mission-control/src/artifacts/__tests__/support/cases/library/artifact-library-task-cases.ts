import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { expect, it } from 'vitest';

import {
  ArtifactFixtures,
  artifactPrincipals,
  otherArtifactWorkspaceId,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import type { ArtifactsDatabase } from '#src/artifacts/__tests__/support/artifacts-database.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

const own = artifactPrincipals.owner;
const colleague = artifactPrincipals.colleague;

/** Narrowing the library to the agent session of a task, against Postgres. */
export class ArtifactLibraryTaskCases {
  static define(database: () => ArtifactsDatabase): void {
    it('narrows to the session of a task, a colleague’s too, and to nothing for one with no session', async () => {
      const tasks = await ArtifactLibraryTaskCases.tasks(database());
      await ArtifactLibraryTaskCases.accepted(database(), 1, {
        artifactId: ArtifactFixtures.ARTIFACT_ID,
        sessionId: 'session-1',
      });
      await ArtifactLibraryTaskCases.accepted(database(), 2, {
        artifactId: ArtifactFixtures.OTHER_ARTIFACT_ID,
        sessionId: 'session-2',
      });
      const idsFor = (taskId: string | undefined): Promise<string[]> =>
        ArtifactLibraryTaskCases.idsIn(database(), {
          workspaceId: foundingWorkspaceId,
          taskId,
        });

      expect(await idsFor(tasks.mine)).toEqual([ArtifactFixtures.ARTIFACT_ID]);
      expect(await idsFor(tasks.colleagues)).toEqual([
        ArtifactFixtures.OTHER_ARTIFACT_ID,
      ]);
      expect(await idsFor(tasks.bare)).toEqual([]);
      expect(await idsFor(undefined)).toHaveLength(2);
    });

    it('never brings another workspace’s artifact for a task id', async () => {
      const tasks = await ArtifactLibraryTaskCases.tasks(database());
      await ArtifactLibraryTaskCases.accepted(database(), 1, {
        artifactId: ArtifactFixtures.ARTIFACT_ID,
        sessionId: 'session-1',
      });

      const elsewhere = await ArtifactLibraryTaskCases.idsIn(database(), {
        workspaceId: otherArtifactWorkspaceId,
        taskId: tasks.mine,
      });

      expect(elsewhere).toEqual([]);
    });
  }

  private static async idsIn(
    database: ArtifactsDatabase,
    props: { workspaceId: string; taskId: string | undefined },
  ): Promise<string[]> {
    const page = await database.library.list({ ...props, limit: 30 });
    return page.entries.map(({ history }) => history.artifact.id);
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

  /** The person's chat that has a session, a colleague's chat on another, and the person's chat that has none yet. */
  private static async tasks(
    database: ArtifactsDatabase,
  ): Promise<{ mine: string; colleagues: string; bare: string }> {
    const { orm } = database.database;
    const threads = await orm
      .insert(researchThreadTable)
      .values([
        { ownerUserId: own, title: 'Mine' },
        { ownerUserId: colleague, title: 'Theirs' },
      ])
      .returning({ id: researchThreadTable.id });
    const [mineThread, colleagueThread] = threads.map(({ id }) => id);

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
          threadId: colleagueThread ?? '',
          ownerUserId: colleague,
          sessionId: 'session-2',
        },
        { ...chat, threadId: mineThread ?? '', ownerUserId: own },
      ])
      .returning({ id: taskTable.id });

    const [mine, colleagues, bare] = rows.map(({ id }) => id);
    return {
      mine: mine ?? '',
      colleagues: colleagues ?? '',
      bare: bare ?? '',
    };
  }
}
