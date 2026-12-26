import { expect } from 'vitest';

import {
  MissionNoteCaseSuite,
  type MissionNoteRepositorySubject,
} from '#src/memory/__tests__/support/cases/mission-note-case-suite.ts';
import {
  MissionNoteFixtures,
  noteIds,
} from '#src/memory/__tests__/support/mission-note-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const scope = {
  repository: 'example/widgets',
  kind: 'epic',
  id: '979',
} as const;
const key = {
  repository: 'example/widgets',
  scopeKind: 'epic',
  scopeId: '979',
} as const;
const here = { ...key, workspaceId: foundingWorkspaceId };
const there = { ...key, workspaceId: noteIds.otherWorkspace };
const colleague = {
  ownerUserId: noteIds.grace,
  reportedBy: noteIds.graceBench,
};

/** What belongs to the workspace rather than to the person whose key wrote a note. */
export class WorkspaceCases {
  static define(subject: MissionNoteRepositorySubject): void {
    WorkspaceCases.keepsEachWorkspaceApart(subject);
    WorkspaceCases.sharesAmongColleagues(subject);
    WorkspaceCases.keepsOneHandoffEach(subject);
    WorkspaceCases.survivesPersonRemoval(subject);
  }

  private static keepsEachWorkspaceApart(
    subject: MissionNoteRepositorySubject,
  ): void {
    MissionNoteCaseSuite.case(
      'neither workspace lists, recalls, edits or deletes the other’s notes',
      subject,
      async () => {
        const repository = subject.repository();
        const ours = MissionNoteFixtures.draft('decision');
        const theirs = MissionNoteFixtures.draft('decision', {
          workspaceId: noteIds.otherWorkspace,
        });
        await repository.store(ours);
        await repository.store(theirs);

        for (const [workspace, own, other] of [
          [here, ours, theirs],
          [there, theirs, ours],
        ] as const) {
          const { workspaceId } = workspace;
          const unknown = { workspaceId, id: other.id };
          const listed = await repository.listNewestFirst(workspace);
          const current = await repository.currentFor({
            workspaceId,
            scopes: [scope],
          });

          expect(listed.map(({ id }) => id)).toEqual([own.id]);
          expect(current.map(({ id }) => id)).toEqual([own.id]);
          expect(await repository.find(unknown)).toBeNull();
          expect(
            await repository.edit({
              ...unknown,
              fields: { choice: 'On disk' },
              editedAt: new Date(),
            }),
          ).toBeNull();
          expect(await repository.delete(unknown)).toBe(false);
        }
        expect(await repository.listForScope(here)).toMatchObject([
          { id: ours.id, editedAt: null },
        ]);
      },
    );
  }

  private static sharesAmongColleagues(
    subject: MissionNoteRepositorySubject,
  ): void {
    MissionNoteCaseSuite.case(
      'a colleague’s handoff takes over, and their copy of a note is a duplicate',
      subject,
      async () => {
        const repository = subject.repository();
        const first = MissionNoteFixtures.draft('handoff');
        const second = MissionNoteFixtures.draft('handoff', colleague);
        await repository.store(first);
        await repository.store(second);

        const again = await repository.store({ ...first, ...colleague });

        expect(again).toMatchObject({
          kind: 'duplicate',
          note: { ownerUserId: noteIds.ada },
        });
        expect(
          await repository.currentFor({
            workspaceId: foundingWorkspaceId,
            scopes: [scope],
          }),
        ).toMatchObject([{ id: second.id }]);
      },
    );
  }

  private static keepsOneHandoffEach(
    subject: MissionNoteRepositorySubject,
  ): void {
    MissionNoteCaseSuite.case(
      'keeps one current handoff in each workspace',
      subject,
      async () => {
        const repository = subject.repository();
        const ours = MissionNoteFixtures.draft('handoff');
        const theirs = MissionNoteFixtures.draft('handoff', {
          workspaceId: noteIds.otherWorkspace,
        });
        await repository.store(ours);
        await repository.store(theirs);

        for (const [workspace, own] of [
          [here, ours],
          [there, theirs],
        ] as const) {
          expect(await repository.listForScope(workspace)).toMatchObject([
            { id: own.id, replacedBy: null },
          ]);
        }
      },
    );
  }

  private static survivesPersonRemoval(
    subject: MissionNoteRepositorySubject,
  ): void {
    MissionNoteCaseSuite.case(
      'keeps the workspace’s note when the person who wrote it is removed',
      subject,
      async () => {
        const draft = MissionNoteFixtures.draft('decision', {
          ownerUserId: noteIds.grace,
        });
        await subject.repository().store(draft);

        await subject.removePerson(noteIds.grace);

        expect(
          await subject
            .repository()
            .find({ workspaceId: foundingWorkspaceId, id: draft.id }),
        ).toMatchObject({ id: draft.id, ownerUserId: null });
      },
    );
  }
}
