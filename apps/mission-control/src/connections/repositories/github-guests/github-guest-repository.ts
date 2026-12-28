import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { connectionGithubGuestCredentialTable } from '#src/connections/repositories/github-guests/github-guests-table.ts';
import type {
  Database,
  DatabaseExecutor,
  Transaction,
} from '#src/platform/services/database/database.ts';

const provider = 'github';

const reviewAccessSchema = z.enum(['granted', 'missing']).nullable();

/** Postgres's unique_violation on the index of one organization per person in a workspace, as node-postgres reports it under Drizzle's query error. */
const duplicateGuestViolationSchema = z.object({
  cause: z.object({
    code: z.literal('23505'),
    constraint: z.literal(
      'connection_github_guest_credential_workspace_person_org_idx',
    ),
  }),
});

/** What a review attempt showed of a guest token. */
export type RecordedReviewAccess = 'granted' | 'missing';

/** A GitHub guest connection as stored. `sealedToken` opens only with the GitHub guest token secret. */
export interface StoredGithubGuest {
  connectionId: string;
  organization: string;
  viewerLogin: string;
  sealedToken: string;
  lastFour: string;
  expiresAt: string | null;
  reviewAccess: RecordedReviewAccess | null;
  checkedAt: string;
  connectedAt: string;
}

export interface NewGithubGuest {
  connectionId: string;
  connectedBy: string;
  workspaceId: string;
  organization: string;
  organizationId: string;
  organizationUrl: string;
  viewerLogin: string;
  sealedToken: string;
  lastFour: string;
  expiresAt: Date | null;
}

export interface GithubGuestRepository {
  /** Stores the organization as a new `guest` connection of the `github` provider with its credential. Null when the person already holds that organization in the workspace, including when two saves race. */
  save(props: NewGithubGuest): Promise<StoredGithubGuest | null>;
  /** The organizations the workspace reads as a guest, by name. */
  list(props: { workspaceId: string }): Promise<StoredGithubGuest[]>;
  find(props: { connectionId: string }): Promise<StoredGithubGuest | null>;
  /** Remembers whether the token may post reviews, as of `at`. False when there is no such guest connection. */
  recordReviewAccess(props: {
    connectionId: string;
    access: RecordedReviewAccess;
    at: Date;
  }): Promise<boolean>;
  /** Deletes the workspace's connection, and with it the credential and anything read through it. False when the workspace has no such guest connection. */
  remove(props: {
    connectionId: string;
    workspaceId: string;
  }): Promise<boolean>;
}

const drizzleGithubGuestRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export class DrizzleGithubGuestRepository implements GithubGuestRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleGithubGuestRepositoryPropsSchema>) {
    this.database =
      drizzleGithubGuestRepositoryPropsSchema.parse(props).database;
  }

  async save(props: NewGithubGuest): Promise<StoredGithubGuest | null> {
    try {
      return await this.database.inWorkspace(props.workspaceId, async (tx) => {
        const inserted = await this.insertUnlessHeld(tx, props);
        return inserted ? this.findOn(tx, props.connectionId) : null;
      });
    } catch (cause) {
      if (duplicateGuestViolationSchema.safeParse(cause).success) {
        return null;
      }
      throw cause;
    }
  }

  async list(props: { workspaceId: string }): Promise<StoredGithubGuest[]> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      this.rows(tx)
        .where(
          and(
            eq(connectionTable.provider, provider),
            eq(connectionTable.kind, 'guest'),
            eq(connectionTable.workspaceId, props.workspaceId),
          ),
        )
        .orderBy(
          asc(connectionGithubGuestCredentialTable.organization),
          asc(connectionGithubGuestCredentialTable.createdAt),
          asc(connectionGithubGuestCredentialTable.connectionId),
        ),
    );
    return rows.map((row) => GithubGuestRows.stored(row));
  }

  async find(props: {
    connectionId: string;
  }): Promise<StoredGithubGuest | null> {
    return this.findOn(this.database.system, props.connectionId);
  }

  async recordReviewAccess(props: {
    connectionId: string;
    access: RecordedReviewAccess;
    at: Date;
  }): Promise<boolean> {
    const updated = await this.database.system
      .update(connectionGithubGuestCredentialTable)
      .set({ reviewAccess: props.access, reviewAccessCheckedAt: props.at })
      .where(
        eq(
          connectionGithubGuestCredentialTable.connectionId,
          props.connectionId,
        ),
      )
      .returning({
        connectionId: connectionGithubGuestCredentialTable.connectionId,
      });
    return updated.length > 0;
  }

  async remove(props: {
    connectionId: string;
    workspaceId: string;
  }): Promise<boolean> {
    const removed = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .delete(connectionTable)
        .where(
          and(
            eq(connectionTable.id, props.connectionId),
            eq(connectionTable.provider, provider),
            eq(connectionTable.kind, 'guest'),
            eq(connectionTable.workspaceId, props.workspaceId),
          ),
        )
        .returning({ id: connectionTable.id }),
    );
    return removed.length > 0;
  }

  /** False, writing nothing, when the person already holds that organization in the workspace. */
  private async insertUnlessHeld(
    transaction: Transaction,
    props: NewGithubGuest,
  ): Promise<boolean> {
    const [existing] = await transaction
      .select({
        connectionId: connectionGithubGuestCredentialTable.connectionId,
      })
      .from(connectionGithubGuestCredentialTable)
      .where(
        and(
          eq(
            connectionGithubGuestCredentialTable.workspaceId,
            props.workspaceId,
          ),
          eq(
            connectionGithubGuestCredentialTable.connectedBy,
            props.connectedBy,
          ),
          eq(
            connectionGithubGuestCredentialTable.organization,
            props.organization,
          ),
        ),
      );
    if (existing !== undefined) {
      return false;
    }

    await transaction.insert(connectionTable).values({
      id: props.connectionId,
      workspaceId: props.workspaceId,
      provider,
      kind: 'guest',
      accountExternalId: props.organizationId,
      accountLogin: props.organization,
      accountKind: 'organization',
      accountUrl: props.organizationUrl,
      connectedBy: props.connectedBy,
    });
    await transaction.insert(connectionGithubGuestCredentialTable).values({
      connectionId: props.connectionId,
      workspaceId: props.workspaceId,
      connectedBy: props.connectedBy,
      organization: props.organization,
      viewerLogin: props.viewerLogin,
      sealedToken: props.sealedToken,
      lastFour: props.lastFour,
      expiresAt: props.expiresAt,
    });
    return true;
  }

  private async findOn(
    executor: DatabaseExecutor,
    connectionId: string,
  ): Promise<StoredGithubGuest | null> {
    const [row] = await this.rows(executor).where(
      and(
        eq(connectionTable.provider, provider),
        eq(connectionTable.id, connectionId),
      ),
    );
    return row === undefined ? null : GithubGuestRows.stored(row);
  }

  private rows(executor: DatabaseExecutor) {
    return executor
      .select({
        connectionId: connectionTable.id,
        connectedAt: connectionTable.createdAt,
        organization: connectionGithubGuestCredentialTable.organization,
        viewerLogin: connectionGithubGuestCredentialTable.viewerLogin,
        sealedToken: connectionGithubGuestCredentialTable.sealedToken,
        lastFour: connectionGithubGuestCredentialTable.lastFour,
        expiresAt: connectionGithubGuestCredentialTable.expiresAt,
        reviewAccess: connectionGithubGuestCredentialTable.reviewAccess,
        checkedAt: connectionGithubGuestCredentialTable.checkedAt,
      })
      .from(connectionTable)
      .innerJoin(
        connectionGithubGuestCredentialTable,
        eq(
          connectionGithubGuestCredentialTable.connectionId,
          connectionTable.id,
        ),
      );
  }
}

interface GithubGuestRow {
  connectionId: string;
  connectedAt: Date;
  organization: string;
  viewerLogin: string;
  sealedToken: string;
  lastFour: string;
  expiresAt: Date | null;
  reviewAccess: string | null;
  checkedAt: Date;
}

class GithubGuestRows {
  static stored(row: GithubGuestRow): StoredGithubGuest {
    return {
      connectionId: row.connectionId,
      organization: row.organization,
      viewerLogin: row.viewerLogin,
      sealedToken: row.sealedToken,
      lastFour: row.lastFour,
      expiresAt: row.expiresAt?.toISOString() ?? null,
      reviewAccess: reviewAccessSchema.parse(row.reviewAccess),
      checkedAt: row.checkedAt.toISOString(),
      connectedAt: row.connectedAt.toISOString(),
    };
  }
}
