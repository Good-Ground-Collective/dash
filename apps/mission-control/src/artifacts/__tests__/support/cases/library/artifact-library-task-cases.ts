import { expect, it } from 'vitest';

import {
  ArtifactFixtures,
  artifactPrincipals,
  otherArtifactWorkspaceId,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import type { ArtifactsDatabase } from '#src/artifacts/__tests__/support/artifacts-database.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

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

    it('brings nothing for the id of another workspace’s task that shares a session', async () => {
      const tasks = await ArtifactLibraryTaskCases.tasks(database());
      await ArtifactLibraryTaskCases.accepted(database(), 1, {
        artifactId: ArtifactFixtures.ARTIFACT_ID,
        sessionId: 'session-1',
      });

      const narrowed = await ArtifactLibraryTaskCases.idsIn(database(), {
        workspaceId: foundingWorkspaceId,
        taskId: tasks.elsewhere,
      });

      expect(narrowed).toEqual([]);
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

  /** The person's chat that has a session, a colleague's chat on another, the person's chat that has none yet, and their chat in another workspace under the first session. */
  private static async tasks(database: ArtifactsDatabase): Promise<{
    mine: string;
    colleagues: string;
    bare: string;
    elsewhere: string;
  }> {
    const { system } = database.database;
    const workspaceId = foundingWorkspaceId;
    const [mineThread, colleagueThread, otherThread] =
      await ArtifactLibraryTaskCases.threads(database);

    const chat = {
      workspaceId,
      origin: 'new',
      benchName: 'desk',
      kind: 'chat',
      question: 'Hi',
    } as const;
    const rows = await system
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
        {
          ...chat,
          workspaceId: otherArtifactWorkspaceId,
          threadId: otherThread ?? '',
          ownerUserId: own,
          sessionId: 'session-1',
        },
      ])
      .returning({ id: taskTable.id });

    const [mine, colleagues, bare, elsewhere] = rows.map(({ id }) => id);
    return {
      mine: mine ?? '',
      colleagues: colleagues ?? '',
      bare: bare ?? '',
      elsewhere: elsewhere ?? '',
    };
  }

  /** The ids of the person's thread, a colleague's and the person's thread in another workspace. */
  private static async threads(database: ArtifactsDatabase): Promise<string[]> {
    const workspaceId = foundingWorkspaceId;
    const threads = await database.database.system
      .insert(researchThreadTable)
      .values([
        { workspaceId, ownerUserId: own, title: 'Mine' },
        { workspaceId, ownerUserId: colleague, title: 'Theirs' },
        {
          workspaceId: otherArtifactWorkspaceId,
          ownerUserId: own,
          title: 'Elsewhere',
        },
      ])
      .returning({ id: researchThreadTable.id });
    return threads.map(({ id }) => id);
  }
}
