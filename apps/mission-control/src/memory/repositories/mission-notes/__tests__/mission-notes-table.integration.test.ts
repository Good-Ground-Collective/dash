import { afterEach, describe, expect, inject, it } from 'vitest';

import { MissionNoteFixtures } from '#src/memory/__tests__/support/mission-note-fixtures.ts';
import { UnplaceableNote } from '#src/memory/__tests__/support/unplaceable-note.ts';
import { DrizzleMissionNoteRepository } from '#src/memory/repositories/mission-notes/mission-note-repository.ts';
import {
  benches,
  DeploymentBeforeMissionWorkspaces,
  people,
  workspaces,
} from '#src/missions/__tests__/support/upgrade/deployment-before-mission-workspaces.ts';

let deployment: DeploymentBeforeMissionWorkspaces;
afterEach(async () => {
  await deployment.database.close();
});

const questionId = DeploymentBeforeMissionWorkspaces.id(800);
const noteRows = `select id, workspace_id as "workspaceId", replaced_by as "replacedBy" from mission_note order by id`;

class Upgrading {
  static async deployment(
    name: string,
  ): Promise<DeploymentBeforeMissionWorkspaces> {
    deployment = await DeploymentBeforeMissionWorkspaces.create(name);
    await deployment.storePeople();
    await deployment.storeWorkspaces();
    return deployment;
  }

  static note(suffix: number, workspaceId: string, replacedBy?: number) {
    return {
      id: DeploymentBeforeMissionWorkspaces.id(suffix),
      workspaceId,
      replacedBy:
        replacedBy === undefined
          ? null
          : DeploymentBeforeMissionWorkspaces.id(replacedBy),
    };
  }

  static notes(): DrizzleMissionNoteRepository {
    return new DrizzleMissionNoteRepository({ database: deployment.database });
  }
}

/** A decision in one workspace marked as replaced by a decision in another. */
class CrossWorkspaceReplacement {
  static async store(): Promise<void> {
    const decision = {
      kind: 'decision' as const,
      ownerUserId: people.ada,
      scopeId: '1',
    };
    await deployment.note({
      ...decision,
      id: 4,
      reportedBy: benches.anvil,
      received: 4,
    });
    await deployment.note({
      ...decision,
      id: 5,
      reportedBy: benches.forge,
      received: 5,
    });
    await deployment.replaced(5, 4);
  }
}

describe.skipIf(inject('databaseUrl') === null)(
  'upgrading stored mission notes into workspaces',
  () => {
    it('places each note by its key, then its question’s key, then its writer', async () => {
      await Upgrading.deployment('dash_test_mission_note_workspaces');
      await deployment.question(questionId, benches.anvil);
      const decision = { kind: 'decision' as const, scopeId: '1', received: 1 };
      const ada = { ...decision, ownerUserId: people.ada };
      await deployment.note({ ...ada, id: 1, reportedBy: benches.forge });
      await deployment.note({ ...ada, id: 2, questionId });
      await deployment.note({ ...ada, id: 3 });
      await deployment.note({ ...decision, id: 4, ownerUserId: people.grace });

      await deployment.upgrade();

      await expect(deployment.rows(noteRows)).resolves.toEqual([
        Upgrading.note(1, workspaces.newer),
        Upgrading.note(2, workspaces.older),
        Upgrading.note(3, workspaces.founding),
        Upgrading.note(4, workspaces.newer),
      ]);
    });
  },
);

describe.skipIf(inject('databaseUrl') === null)(
  'upgrading a note that no workspace can take',
  () => {
    it('stops with what to do, and leaves every row as it was', async () => {
      deployment = await UnplaceableNote.deployment(
        'dash_test_mission_note_unplaced',
      );
      const before = await UnplaceableNote.stored(deployment);

      await expect(deployment.upgrade()).rejects.toMatchObject({
        cause: {
          message:
            "Mission notes with no workspace to go to: 1. Make each note's owner a member of a workspace, then run the upgrade again.",
        },
      });

      await expect(UnplaceableNote.stored(deployment)).resolves.toEqual(before);
      await expect(
        deployment.rows(
          `select to_regclass('mission_note_resume') as "table", (select count(*)::int from information_schema.columns where table_name in ('mission_note', 'mission_note_mark', 'mission_status') and column_name = 'workspace_id') as "columns"`,
        ),
      ).resolves.toEqual([{ table: null, columns: 0 }]);
    });

    it('runs once the owner is a member, and files the note there', async () => {
      deployment = await UnplaceableNote.deployment(
        'dash_test_mission_note_unplaced_retry',
      );
      await expect(deployment.upgrade()).rejects.toThrow();
      await deployment.run([
        `insert into workspace_member (workspace_id, user_id, role) values ('${workspaces.older}', '${people.linus}', 'member')`,
      ]);

      await deployment.upgrade();

      await expect(
        deployment.rows(
          `select workspace_id as "workspaceId" from mission_note where id = '${DeploymentBeforeMissionWorkspaces.id(3)}'`,
        ),
      ).resolves.toEqual([{ workspaceId: workspaces.older }]);
    });
  },
);

describe.skipIf(inject('databaseUrl') === null)(
  'upgrading a scope with several current handoffs',
  () => {
    it('cuts replacements across workspaces and chains a scope’s current handoffs', async () => {
      await Upgrading.deployment('dash_test_mission_note_chains');
      const scope = { scopeId: '1', reportedBy: benches.forge };
      await deployment.note({
        ...scope,
        id: 1,
        ownerUserId: people.ada,
        received: 1,
      });
      await deployment.note({
        ...scope,
        id: 2,
        ownerUserId: people.grace,
        received: 2,
      });
      await deployment.note({
        ...scope,
        id: 3,
        ownerUserId: people.linus,
        received: 3,
      });
      await CrossWorkspaceReplacement.store();

      await deployment.upgrade();

      await expect(deployment.rows(noteRows)).resolves.toEqual([
        Upgrading.note(1, workspaces.newer, 2),
        Upgrading.note(2, workspaces.newer, 3),
        Upgrading.note(3, workspaces.newer),
        Upgrading.note(4, workspaces.older),
        Upgrading.note(5, workspaces.newer),
      ]);
      const notes = Upgrading.notes();
      await notes.delete({
        workspaceId: workspaces.newer,
        id: DeploymentBeforeMissionWorkspaces.id(3),
      });
      await expect(
        notes.find({
          workspaceId: workspaces.newer,
          id: DeploymentBeforeMissionWorkspaces.id(2),
        }),
      ).resolves.toMatchObject({ replacedBy: null });
    });
  },
);

describe.skipIf(inject('databaseUrl') === null)(
  'the handoff of a mission running across the upgrade',
  () => {
    it('replaces a running mission’s handoff with its next one', async () => {
      await Upgrading.deployment('dash_test_mission_note_running');
      await deployment.note({
        id: 1,
        ownerUserId: people.ada,
        reportedBy: benches.forge,
        scopeId: '979',
        received: 1,
      });

      await deployment.upgrade();

      const notes = Upgrading.notes();
      const next = MissionNoteFixtures.draft('handoff', {
        workspaceId: workspaces.newer,
        ownerUserId: people.ada,
        reportedBy: benches.forge,
      });
      await expect(notes.store(next)).resolves.toMatchObject({
        kind: 'created',
      });
      await expect(
        notes.find({
          workspaceId: workspaces.newer,
          id: DeploymentBeforeMissionWorkspaces.id(1),
        }),
      ).resolves.toMatchObject({ replacedBy: next.id });
    });
  },
);

describe.skipIf(inject('databaseUrl') === null)(
  'upgrading stored mission note marks into workspaces',
  () => {
    it('places each by its owner’s newest note in the scope, shares the resume and drops the unseen and those with no workspace to go to', async () => {
      await Upgrading.deployment('dash_test_mission_mark_workspaces');
      const scope = { kind: 'decision' as const, scopeId: '1' };
      await deployment.note({
        ...scope,
        id: 1,
        ownerUserId: people.ada,
        reportedBy: benches.anvil,
        received: 1,
      });
      await deployment.note({
        ...scope,
        id: 2,
        ownerUserId: people.ada,
        reportedBy: benches.forge,
        received: 2,
      });
      await deployment.mark({
        ownerUserId: people.ada,
        scopeId: '1',
        seen: 5,
        resumed: 6,
      });
      await deployment.mark({
        ownerUserId: people.grace,
        scopeId: '1',
        resumed: 8,
      });
      await deployment.mark({
        ownerUserId: people.linus,
        scopeId: '1',
        seen: 7,
        resumed: 4,
      });

      await deployment.upgrade();

      await expect(
        deployment.rows(
          `select owner_user_id as "ownerUserId", workspace_id as "workspaceId" from mission_note_mark order by owner_user_id`,
        ),
      ).resolves.toEqual([
        { ownerUserId: people.ada, workspaceId: workspaces.newer },
      ]);
      await expect(
        deployment.rows(
          `select workspace_id as "workspaceId", to_char(resumed_at at time zone 'utc', 'MI') as "minute" from mission_note_resume order by workspace_id`,
        ),
      ).resolves.toEqual([{ workspaceId: workspaces.newer, minute: '08' }]);
    });
  },
);

describe.skipIf(inject('databaseUrl') === null)(
  'upgrading notes in a deployment with no workspace',
  () => {
    it('founds one with every person in it, the first as owner, and files the notes there', async () => {
      deployment = await DeploymentBeforeMissionWorkspaces.create(
        'dash_test_mission_no_workspace',
      );
      await deployment.storePeople();
      await deployment.note({
        id: 1,
        ownerUserId: people.grace,
        scopeId: '1',
        received: 1,
      });

      await deployment.upgrade();

      await expect(deployment.rows(noteRows)).resolves.toEqual([
        Upgrading.note(1, workspaces.founding),
      ]);
      await expect(
        deployment.rows(
          `select user_id as "userId", role from workspace_member order by user_id`,
        ),
      ).resolves.toEqual([
        { userId: people.ada, role: 'owner' },
        { userId: people.grace, role: 'member' },
        { userId: people.linus, role: 'member' },
      ]);
    });
  },
);
