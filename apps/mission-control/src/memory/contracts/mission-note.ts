import type {
  MissionNoteAuthor,
  MissionDecision,
  MissionHandoff,
  MissionObservation,
  MissionProblem,
  missionNoteKinds,
} from '@good-ground-collective/agentic-communication-standards';

import type { MissionScopeKind } from '#src/missions/contracts/mission-status-record.ts';

export type MissionNoteKind = (typeof missionNoteKinds)[number];

/** A note an agent sent, whichever of the four kinds it is. */
export type MissionNoteMessage =
  MissionDecision | MissionProblem | MissionObservation | MissionHandoff;

/** The text and flags a kind keeps of its own; a field the note left out is absent. */
export type MissionNoteFields = Record<string, string | boolean>;

/** The place notes are filed: the workspace's, for one repository and scope. `repository` is an empty string when the scope has none. */
export interface MissionNoteKey {
  workspaceId: string;
  repository: string;
  scopeKind: MissionScopeKind;
  scopeId: string;
}

/** A note ready to be stored. `ownerUserId` is whose key or answer wrote it. `replaces` names the earlier note of the same kind and scope that this one takes the place of. */
export interface MissionNoteDraft extends MissionNoteKey {
  id: string;
  ownerUserId: string;
  reportedBy: string | null;
  ticketRef: string | null;
  kind: MissionNoteKind;
  fields: MissionNoteFields;
  author: MissionNoteAuthor;
  replaces: string | null;
  writtenAt: Date;
}

/** A decision made from an answered question. `questionIndex` is the position of the part it came from, and the pair is stored at most once. */
export interface QuestionDecisionDraft extends MissionNoteDraft {
  kind: 'decision';
  questionId: string;
  questionIndex: number;
}

/** A stored note. `writtenAt` is the agent's clock and `receivedAt` is when Mission Control took the note in. `replacedBy` is the note that took its place, `reportedBy` is the key that wrote it, which is null once that key is deleted, and `ownerUserId` is whose key or answer wrote it, which is null once that person is removed. */
export interface MissionNoteRecord extends MissionNoteKey {
  id: string;
  ownerUserId: string | null;
  reportedBy: string | null;
  ticketRef: string | null;
  kind: MissionNoteKind;
  fields: MissionNoteFields;
  author: MissionNoteAuthor;
  replacedBy: string | null;
  questionId: string | null;
  questionIndex: number | null;
  writtenAt: Date;
  receivedAt: Date;
  editedAt: Date | null;
}

/**
 * What storing a note did. `duplicate` is a note with that id already stored for the same
 * workspace, `id-in-use` one stored for another workspace, and the last two refusals leave nothing stored.
 */
export type MissionNoteStoreResult =
  | { kind: 'created'; note: MissionNoteRecord }
  | { kind: 'duplicate'; note: MissionNoteRecord }
  | { kind: 'id-in-use' }
  | { kind: 'observation-limit' }
  | { kind: 'unknown-replaces' };
