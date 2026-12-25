import type { MissionScopeKeyValue } from '@good-ground-collective/agentic-communication-standards';

import { InMemoryMissionNotes } from '#src/memory/__tests__/support/in-memory-mission-notes.ts';
import {
  MissionNoteFixtures,
  noteIds,
} from '#src/memory/__tests__/support/mission-note-fixtures.ts';
import {
  RecallTracker,
  recallUrls,
} from '#src/memory/__tests__/support/recall-tracker.ts';
import { StoredMissionRecall } from '#src/memory/services/mission-recall/mission-recall.ts';
import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** The scopes the recall tests file notes under. */
export const recallScopes = {
  epic: { repository: 'example/widgets', kind: 'epic', id: '979' },
  siblingEpic: { repository: 'example/widgets', kind: 'epic', id: '980' },
  initiative: { repository: 'example', kind: 'initiative', id: '5' },
  otherInitiative: { repository: 'example', kind: 'initiative', id: '6' },
} as const satisfies Record<string, MissionScopeKeyValue>;

/** The tracker nodes of those scopes. */
export const recallNodes = {
  epic: { nodeId: 'e979', url: recallUrls.epic },
  siblingEpic: { nodeId: 'e980', url: recallUrls.otherEpic },
  initiative: { nodeId: 'i5', url: recallUrls.initiative },
  otherInitiative: { nodeId: 'i6', url: recallUrls.otherInitiative },
} as const;

/** Ada's notes and tracker in memory, with the recall that reads both. */
export class RecallWorld {
  readonly notes = new InMemoryMissionNotes();
  readonly tracker: RecallTracker;
  private readonly recall: StoredMissionRecall;

  constructor() {
    const records = new InMemoryObjectiveRecords();
    this.tracker = new RecallTracker({ records, connectedBy: noteIds.ada });
    this.recall = new StoredMissionRecall({
      notes: this.notes,
      objectives: records,
    });
  }

  /** Files a note of `kind` for Ada under `scope`, and answers its id. */
  async file(
    kind: Parameters<typeof MissionNoteFixtures.draft>[0],
    scope: MissionScopeKeyValue,
    changes: Parameters<typeof MissionNoteFixtures.draft>[1] = {},
  ): Promise<string> {
    const draft = MissionNoteFixtures.draft(kind, {
      repository: scope.repository,
      scopeKind: scope.kind,
      scopeId: scope.id,
      ...changes,
    });
    await this.notes.store(draft);
    return draft.id;
  }

  /** The ids of the notes Ada's agents recall for `scope`, in order. */
  async recalled(scope: MissionScopeKeyValue): Promise<string[]> {
    const memory = await this.recall.recall({
      ownerUserId: noteIds.ada,
      workspaceId: foundingWorkspaceId,
      scope,
    });
    return memory.notes.map((note) => note.noteId);
  }

  /** A placement of the epic node in the initiative node. */
  static placed(initiativeNodeId: string, epicNodeId: string) {
    return { initiativeNodeId, epicNodeId };
  }
}
