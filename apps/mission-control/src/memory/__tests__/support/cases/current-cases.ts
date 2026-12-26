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

const epic = {
  repository: 'example/widgets',
  kind: 'epic',
  id: '979',
} as const;
const initiative = {
  repository: 'example',
  kind: 'initiative',
  id: '5',
} as const;

/** What reading the current notes of several scopes does. */
export class CurrentCases {
  static define(subject: MissionNoteRepositorySubject): void {
    CurrentCases.readsSeveralScopes(subject);
    CurrentCases.leavesOutReplacedAndFixed(subject);
  }

  private static readsSeveralScopes(
    subject: MissionNoteRepositorySubject,
  ): void {
    MissionNoteCaseSuite.case(
      'currentFor reads several scopes',
      subject,
      async () => {
        const repository = subject.repository();
        const older = MissionNoteFixtures.draft('decision', {
          writtenAt: new Date('2026-12-05T10:00:00Z'),
        });
        const newer = MissionNoteFixtures.draft('decision', {
          scopeKind: 'initiative',
          repository: 'example',
          scopeId: '5',
          writtenAt: new Date('2026-12-06T10:00:00Z'),
        });
        for (const draft of [
          older,
          newer,
          MissionNoteFixtures.draft('decision', { scopeId: '980' }),
          MissionNoteFixtures.draft('decision', {
            workspaceId: noteIds.otherWorkspace,
          }),
        ]) {
          await repository.store(draft);
        }

        const current = await repository.currentFor({
          workspaceId: foundingWorkspaceId,
          scopes: [epic, initiative],
        });

        expect(current.map(({ id }) => id)).toEqual([newer.id, older.id]);
        expect(
          await repository.currentFor({
            workspaceId: foundingWorkspaceId,
            scopes: [],
          }),
        ).toEqual([]);
      },
    );
  }

  private static leavesOutReplacedAndFixed(
    subject: MissionNoteRepositorySubject,
  ): void {
    MissionNoteCaseSuite.case(
      'currentFor leaves out replaced notes and fixed problems',
      subject,
      async () => {
        const repository = subject.repository();
        const earlier = MissionNoteFixtures.draft('decision');
        const later = MissionNoteFixtures.draft('decision', {
          replaces: earlier.id,
        });
        const open = MissionNoteFixtures.draft('problem');
        const fixed = MissionNoteFixtures.draft('problem', {
          fields: {
            whatBroke: 'Fixed.',
            tried: 'A patch.',
            fixed: true,
            area: 'tooling',
          },
        });
        for (const draft of [earlier, later, open, fixed]) {
          await repository.store(draft);
        }

        const current = await repository.currentFor({
          workspaceId: foundingWorkspaceId,
          scopes: [epic],
        });

        expect(current.map(({ id }) => id).toSorted()).toEqual(
          [later.id, open.id].toSorted(),
        );
      },
    );
  }
}
