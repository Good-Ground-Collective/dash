import {
  type MissionScopeKeyValue,
  missionObservationsPerTicket,
} from '@good-ground-collective/agentic-communication-standards';
import { and, asc, desc, eq, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';

import type {
  MissionNoteDraft,
  MissionNoteFields,
  MissionNoteKey,
  MissionNoteRecord,
  MissionNoteStoreResult,
  QuestionDecisionDraft,
} from '#src/memory/contracts/mission-note.ts';
import { DrizzleMissionNoteMemberChanges } from '#src/memory/repositories/mission-notes/mission-note-member-changes.ts';
import { MissionNoteRows } from '#src/memory/repositories/mission-notes/mission-note-rows.ts';
import { missionNoteTable } from '#src/memory/repositories/mission-notes/mission-notes-table.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

const drizzleMissionNoteRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface MissionNoteRepository {
  /**
   * Files the note under its workspace and scope. A note whose id is already stored for the
   * workspace is a `duplicate`, and for another workspace `id-in-use`. A fourth observation for the same scope and
   * ticket is refused as `observation-limit`. Observations with no ticket, or one `TicketRef`
   * cannot place, share one limit per scope. A `replaces` that names no current note of the
   * same kind, workspace and scope is refused as `unknown-replaces`. Nothing is stored then. A decision or problem
   * marks the note it replaces as replaced by it. A handoff replaces the scope's current one, so a
   * scope has at most one.
   */
  store(draft: MissionNoteDraft): Promise<MissionNoteStoreResult>;
  /** Files a decision made from an answered question, and answers it. Answers `null` and stores nothing when the question part already has a decision. */
  insertFromQuestion(
    draft: QuestionDecisionDraft,
  ): Promise<MissionNoteRecord | null>;
  /** The workspace's note with this id, or `null` when there is none. */
  find(props: {
    workspaceId: string;
    id: string;
  }): Promise<MissionNoteRecord | null>;
  /** Every note filed under the key, replaced ones included, oldest first. */
  listForScope(key: MissionNoteKey): Promise<MissionNoteRecord[]>;
  /** Every note filed under the key, replaced ones included, newest first. */
  listNewestFirst(key: MissionNoteKey): Promise<MissionNoteRecord[]>;
  /** Lays `fields` over the workspace's note with this id, keeping the fields it does not name, and sets `editedAt`. Answers the changed note, or `null` when the workspace has none with this id. The author stays. */
  edit(props: {
    workspaceId: string;
    id: string;
    fields: MissionNoteFields;
    editedAt: Date;
  }): Promise<MissionNoteRecord | null>;
  /** Deletes the workspace's note with this id and answers whether there was one. A note it had replaced becomes current again, unless the deleted note was itself replaced, in which case that later note takes over. */
  delete(props: { workspaceId: string; id: string }): Promise<boolean>;
  /** The workspace's current notes filed under any of `scopes`, newest first: those not replaced, leaving out problems marked fixed. */
  currentFor(props: {
    workspaceId: string;
    scopes: readonly MissionScopeKeyValue[];
  }): Promise<MissionNoteRecord[]>;
}

export class DrizzleMissionNoteRepository implements MissionNoteRepository {
  private readonly database: Database;
  private readonly memberChanges: DrizzleMissionNoteMemberChanges;

  constructor(props: z.input<typeof drizzleMissionNoteRepositoryPropsSchema>) {
    this.database =
      drizzleMissionNoteRepositoryPropsSchema.parse(props).database;
    this.memberChanges = new DrizzleMissionNoteMemberChanges({
      database: this.database,
    });
  }

  async store(draft: MissionNoteDraft): Promise<MissionNoteStoreResult> {
    return this.database.inWorkspace(
      draft.workspaceId,
      async (transaction): Promise<MissionNoteStoreResult> => {
        await transaction.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${JSON.stringify([draft.workspaceId, draft.repository, draft.scopeKind, draft.scopeId])}, 0))`,
        );

        const [existing] = await transaction
          .select()
          .from(missionNoteTable)
          .where(DrizzleMissionNoteRepository.withId(draft))
          .limit(1);
        if (existing !== undefined) {
          return { kind: 'duplicate', note: MissionNoteRows.record(existing) };
        }

        if (
          draft.kind === 'observation' &&
          (await DrizzleMissionNoteRepository.observationCount({
            transaction,
            draft,
          })) >= missionObservationsPerTicket
        ) {
          return { kind: 'observation-limit' };
        }

        if (
          draft.replaces !== null &&
          !(await DrizzleMissionNoteRepository.isCurrent({
            transaction,
            draft,
            replaces: draft.replaces,
          }))
        ) {
          return { kind: 'unknown-replaces' };
        }

        const note = await DrizzleMissionNoteRepository.insert({
          transaction,
          draft,
        });
        return note === null
          ? { kind: 'id-in-use' }
          : { kind: 'created', note };
      },
    );
  }

  async insertFromQuestion(
    draft: QuestionDecisionDraft,
  ): Promise<MissionNoteRecord | null> {
    const { replaces: _replaces, ...values } = draft;
    const [inserted] = await this.database.inWorkspace(
      draft.workspaceId,
      (tx) =>
        tx
          .insert(missionNoteTable)
          .values({ ...values, replacedBy: null, receivedAt: new Date() })
          .onConflictDoNothing()
          .returning(),
    );
    return inserted === undefined ? null : MissionNoteRows.record(inserted);
  }

  async find(props: {
    workspaceId: string;
    id: string;
  }): Promise<MissionNoteRecord | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(missionNoteTable)
        .where(DrizzleMissionNoteRepository.withId(props))
        .limit(1),
    );
    return row === undefined ? null : MissionNoteRows.record(row);
  }

  async listForScope(key: MissionNoteKey): Promise<MissionNoteRecord[]> {
    const rows = await this.database.inWorkspace(key.workspaceId, (tx) =>
      tx
        .select()
        .from(missionNoteTable)
        .where(DrizzleMissionNoteRepository.inScope(key))
        .orderBy(asc(missionNoteTable.writtenAt), asc(missionNoteTable.id)),
    );
    return rows.map((row) => MissionNoteRows.record(row));
  }

  async listNewestFirst(key: MissionNoteKey): Promise<MissionNoteRecord[]> {
    const rows = await this.database.inWorkspace(key.workspaceId, (tx) =>
      tx
        .select()
        .from(missionNoteTable)
        .where(DrizzleMissionNoteRepository.inScope(key))
        .orderBy(desc(missionNoteTable.writtenAt), desc(missionNoteTable.id)),
    );
    return rows.map((row) => MissionNoteRows.record(row));
  }

  async edit(props: {
    workspaceId: string;
    id: string;
    fields: MissionNoteFields;
    editedAt: Date;
  }): Promise<MissionNoteRecord | null> {
    return this.memberChanges.edit(props);
  }

  async delete(props: { workspaceId: string; id: string }): Promise<boolean> {
    return this.memberChanges.delete(props);
  }

  async currentFor(props: {
    workspaceId: string;
    scopes: readonly MissionScopeKeyValue[];
  }): Promise<MissionNoteRecord[]> {
    if (props.scopes.length === 0) {
      return [];
    }
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(missionNoteTable)
        .where(
          and(
            eq(missionNoteTable.workspaceId, props.workspaceId),
            or(
              ...props.scopes.map((scope) =>
                and(
                  eq(missionNoteTable.repository, scope.repository),
                  eq(missionNoteTable.scopeKind, scope.kind),
                  eq(missionNoteTable.scopeId, scope.id),
                ),
              ),
            ),
            isNull(missionNoteTable.replacedBy),
            sql`not (${missionNoteTable.kind} = 'problem' and ${missionNoteTable.fields} ->> 'fixed' = 'true')`,
          ),
        )
        .orderBy(desc(missionNoteTable.writtenAt), asc(missionNoteTable.id)),
    );
    return rows.map((row) => MissionNoteRows.record(row));
  }

  private static inScope(key: MissionNoteKey) {
    return and(
      eq(missionNoteTable.workspaceId, key.workspaceId),
      eq(missionNoteTable.repository, key.repository),
      eq(missionNoteTable.scopeKind, key.scopeKind),
      eq(missionNoteTable.scopeId, key.scopeId),
    );
  }

  private static withId(note: { workspaceId: string; id: string }) {
    return and(
      eq(missionNoteTable.workspaceId, note.workspaceId),
      eq(missionNoteTable.id, note.id),
    );
  }

  private static async observationCount(props: {
    transaction: DatabaseExecutor;
    draft: MissionNoteDraft;
  }): Promise<number> {
    const { draft } = props;
    const rows = await props.transaction
      .select({ id: missionNoteTable.id })
      .from(missionNoteTable)
      .where(
        and(
          DrizzleMissionNoteRepository.inScope(draft),
          eq(missionNoteTable.kind, 'observation'),
          draft.ticketRef === null
            ? isNull(missionNoteTable.ticketRef)
            : eq(missionNoteTable.ticketRef, draft.ticketRef),
        ),
      );
    return rows.length;
  }

  private static async isCurrent(props: {
    transaction: DatabaseExecutor;
    draft: MissionNoteDraft;
    replaces: string;
  }): Promise<boolean> {
    const { draft, replaces } = props;
    const rows = await props.transaction
      .select({ id: missionNoteTable.id })
      .from(missionNoteTable)
      .where(
        and(
          DrizzleMissionNoteRepository.inScope(draft),
          eq(missionNoteTable.id, replaces),
          eq(missionNoteTable.kind, draft.kind),
          isNull(missionNoteTable.replacedBy),
        ),
      );
    return rows.length > 0;
  }

  /**
   * Inserts the note and marks what it replaces. A new handoff goes in already marked as replaced
   * by itself, because the index of current handoffs would refuse a second current one; the
   * handoff it takes over from is marked, and only then does the new one become current.
   * Answers `null` and changes nothing when the id is taken by a note this workspace cannot see.
   */
  private static async insert(props: {
    transaction: DatabaseExecutor;
    draft: MissionNoteDraft;
  }): Promise<MissionNoteRecord | null> {
    const { transaction, draft } = props;
    const currentHandoffs =
      draft.kind === 'handoff'
        ? await transaction
            .select({ id: missionNoteTable.id })
            .from(missionNoteTable)
            .where(
              and(
                DrizzleMissionNoteRepository.inScope(draft),
                eq(missionNoteTable.kind, 'handoff'),
                isNull(missionNoteTable.replacedBy),
              ),
            )
        : [];
    const takesOver = currentHandoffs.length > 0;

    const [inserted] = await transaction
      .insert(missionNoteTable)
      .values({
        ...draft,
        replacedBy: takesOver ? draft.id : null,
        receivedAt: new Date(),
      })
      .onConflictDoNothing({ target: missionNoteTable.id })
      .returning();
    if (inserted === undefined) {
      return null;
    }

    const replacedIds = [
      ...(draft.replaces === null ? [] : [draft.replaces]),
      ...currentHandoffs.map(({ id }) => id),
    ];
    for (const id of replacedIds) {
      await transaction
        .update(missionNoteTable)
        .set({ replacedBy: draft.id })
        .where(eq(missionNoteTable.id, id));
    }
    if (!takesOver) {
      return MissionNoteRows.record(inserted);
    }

    const [current] = await transaction
      .update(missionNoteTable)
      .set({ replacedBy: null })
      .where(eq(missionNoteTable.id, draft.id))
      .returning();
    return MissionNoteRows.record(current ?? inserted);
  }
}
