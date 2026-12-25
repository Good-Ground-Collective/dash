import type {
  MissionMemory,
  MissionScopeKeyValue,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type {
  MissionNoteKind,
  MissionNoteRecord,
} from '#src/memory/contracts/mission-note.ts';
import type { MissionNoteRepository } from '#src/memory/repositories/mission-notes/mission-note-repository.ts';
import { MissionMemoryNotes } from '#src/memory/services/mission-recall/mission-memory-notes.ts';
import { MissionPlacements } from '#src/memory/services/mission-recall/mission-placements.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';

const storedMissionRecallPropsSchema = z.object({
  notes: z.custom<Pick<MissionNoteRepository, 'currentFor'>>(),
  objectives: z.custom<Pick<ObjectiveRecordReader, 'placementsFor'>>(),
});

const kindOrder: readonly MissionNoteKind[] = [
  'handoff',
  'decision',
  'problem',
  'observation',
];

export interface MissionRecall {
  /** The notes `ownerUserId`'s agents see for one mission in the workspace, as a `mission-memory`. An epic recalls its own notes of every kind and those of every open initiative it is placed in. An initiative recalls its own notes of every kind and the decisions and problems of every open epic placed in it. Replaced notes and fixed problems are left out, and a closed mission holds none. A mission Dash has no record of is open. Notes are ordered handoff, decision, problem, observation; within a kind the mission's own come first, newest first. */
  recall(props: {
    ownerUserId: string;
    workspaceId: string;
    scope: MissionScopeKeyValue;
  }): Promise<MissionMemory>;
}

/** Works out a mission's recall set from the notes and the workspace's objective records, which it reads on every call and never keeps. */
export class StoredMissionRecall implements MissionRecall {
  private readonly notes: Pick<MissionNoteRepository, 'currentFor'>;
  private readonly objectives: Pick<ObjectiveRecordReader, 'placementsFor'>;

  constructor(props: z.input<typeof storedMissionRecallPropsSchema>) {
    const parsed = storedMissionRecallPropsSchema.parse(props);
    this.notes = parsed.notes;
    this.objectives = parsed.objectives;
  }

  async recall(props: {
    ownerUserId: string;
    workspaceId: string;
    scope: MissionScopeKeyValue;
  }): Promise<MissionMemory> {
    const { ownerUserId, scope } = props;
    const placement = MissionPlacements.of({
      connections: await this.objectives.placementsFor({
        workspaceId: props.workspaceId,
      }),
      scope,
    });
    if (placement.closed) {
      return MissionMemoryNotes.of({ scope, notes: [] });
    }

    const own = MissionPlacements.identity(scope);
    const current = await this.notes.currentFor({
      ownerUserId,
      scopes: [scope, ...placement.related],
    });
    const isOwn = (note: MissionNoteRecord) =>
      MissionPlacements.identity({
        repository: note.repository,
        kind: note.scopeKind,
        id: note.scopeId,
      }) === own;
    const shown = current.filter(
      (note) =>
        isOwn(note) ||
        scope.kind === 'epic' ||
        note.kind === 'decision' ||
        note.kind === 'problem',
    );

    return MissionMemoryNotes.of({
      scope,
      notes: shown.toSorted(
        (left, right) =>
          kindOrder.indexOf(left.kind) - kindOrder.indexOf(right.kind) ||
          Number(isOwn(right)) - Number(isOwn(left)),
      ),
    });
  }
}
