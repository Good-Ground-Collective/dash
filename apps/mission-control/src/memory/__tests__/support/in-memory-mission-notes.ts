import {
  type MissionScopeKeyValue,
  missionObservationsPerTicket,
} from '@good-ground-collective/agentic-communication-standards';

import type {
  MissionNoteDraft,
  MissionNoteFields,
  MissionNoteKey,
  MissionNoteRecord,
  MissionNoteStoreResult,
  QuestionDecisionDraft,
} from '#src/memory/contracts/mission-note.ts';
import type { MissionNoteRepository } from '#src/memory/repositories/mission-notes/mission-note-repository.ts';

/** Mission notes held in memory, with the same rules as the Postgres repository. */
export class InMemoryMissionNotes implements MissionNoteRepository {
  private readonly stored = new Map<string, MissionNoteRecord>();

  size(): number {
    return this.stored.size;
  }

  /** Forgets the person who wrote their notes, as removing the person does. */
  removePerson(userId: string): void {
    for (const note of this.stored.values()) {
      if (note.ownerUserId === userId) {
        note.ownerUserId = null;
      }
    }
  }

  /** Forgets the key that wrote its notes, as deleting its service account does. */
  deleteKey(principalId: string): void {
    for (const note of this.stored.values()) {
      if (note.reportedBy === principalId) {
        note.reportedBy = null;
      }
    }
  }

  async store(draft: MissionNoteDraft): Promise<MissionNoteStoreResult> {
    const existing = this.stored.get(draft.id);
    if (existing !== undefined) {
      return existing.workspaceId === draft.workspaceId
        ? { kind: 'duplicate', note: structuredClone(existing) }
        : { kind: 'id-in-use' };
    }

    const inScope = this.filed(draft);
    if (
      draft.kind === 'observation' &&
      inScope.filter(
        (note) =>
          note.kind === 'observation' && note.ticketRef === draft.ticketRef,
      ).length >= missionObservationsPerTicket
    ) {
      return { kind: 'observation-limit' };
    }

    const replaced = inScope.filter(
      (note) =>
        note.replacedBy === null &&
        note.kind === draft.kind &&
        (note.id === draft.replaces || draft.kind === 'handoff'),
    );
    if (draft.replaces !== null && replaced.length === 0) {
      return { kind: 'unknown-replaces' };
    }

    for (const note of replaced) {
      note.replacedBy = draft.id;
    }

    const note: MissionNoteRecord = {
      id: draft.id,
      workspaceId: draft.workspaceId,
      ownerUserId: draft.ownerUserId,
      reportedBy: draft.reportedBy,
      repository: draft.repository,
      scopeKind: draft.scopeKind,
      scopeId: draft.scopeId,
      ticketRef: draft.ticketRef,
      kind: draft.kind,
      fields: structuredClone(draft.fields),
      author: structuredClone(draft.author),
      replacedBy: null,
      questionId: null,
      questionIndex: null,
      writtenAt: draft.writtenAt,
      receivedAt: new Date(),
      editedAt: null,
    };
    this.stored.set(note.id, note);
    return { kind: 'created', note: structuredClone(note) };
  }

  async insertFromQuestion(
    draft: QuestionDecisionDraft,
  ): Promise<MissionNoteRecord | null> {
    const taken = [...this.stored.values()].some(
      (note) =>
        note.questionId === draft.questionId &&
        note.questionIndex === draft.questionIndex,
    );
    if (taken) {
      return null;
    }

    const { replaces: _replaces, ...values } = draft;
    const note: MissionNoteRecord = {
      ...structuredClone(values),
      replacedBy: null,
      editedAt: null,
      receivedAt: new Date(),
    };
    this.stored.set(note.id, note);
    return structuredClone(note);
  }

  async find(props: {
    workspaceId: string;
    id: string;
  }): Promise<MissionNoteRecord | null> {
    const note = this.stored.get(props.id);
    return note?.workspaceId === props.workspaceId
      ? structuredClone(note)
      : null;
  }

  async listForScope(key: MissionNoteKey): Promise<MissionNoteRecord[]> {
    return this.filed(key)
      .toSorted(
        (left, right) =>
          left.writtenAt.getTime() - right.writtenAt.getTime() ||
          left.id.localeCompare(right.id),
      )
      .map((note) => structuredClone(note));
  }

  async listNewestFirst(key: MissionNoteKey): Promise<MissionNoteRecord[]> {
    return (await this.listForScope(key)).reverse();
  }

  async edit(props: {
    workspaceId: string;
    id: string;
    fields: MissionNoteFields;
    editedAt: Date;
  }): Promise<MissionNoteRecord | null> {
    const note = this.stored.get(props.id);
    if (note?.workspaceId !== props.workspaceId) {
      return null;
    }
    note.fields = { ...note.fields, ...structuredClone(props.fields) };
    note.editedAt = props.editedAt;
    return structuredClone(note);
  }

  async delete(props: { workspaceId: string; id: string }): Promise<boolean> {
    const note = this.stored.get(props.id);
    if (note?.workspaceId !== props.workspaceId) {
      return false;
    }
    for (const other of this.stored.values()) {
      if (other.replacedBy === note.id) {
        other.replacedBy = note.replacedBy;
      }
    }
    this.stored.delete(note.id);
    return true;
  }

  async currentFor(props: {
    workspaceId: string;
    scopes: readonly MissionScopeKeyValue[];
  }): Promise<MissionNoteRecord[]> {
    return [...this.stored.values()]
      .filter(
        (note) =>
          note.workspaceId === props.workspaceId &&
          props.scopes.some(
            (scope) =>
              note.repository === scope.repository &&
              note.scopeKind === scope.kind &&
              note.scopeId === scope.id,
          ) &&
          note.replacedBy === null &&
          !(note.kind === 'problem' && note.fields['fixed'] === true),
      )
      .toSorted(
        (left, right) =>
          right.writtenAt.getTime() - left.writtenAt.getTime() ||
          left.id.localeCompare(right.id),
      )
      .map((note) => structuredClone(note));
  }

  private filed(key: MissionNoteKey): MissionNoteRecord[] {
    return [...this.stored.values()].filter(
      (note) =>
        note.workspaceId === key.workspaceId &&
        note.repository === key.repository &&
        note.scopeKind === key.scopeKind &&
        note.scopeId === key.scopeId,
    );
  }
}
