import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';

import {
  type PrincipalKind,
  type ServicePrincipal,
  servicePrincipalSchema,
} from '#src/auth/contracts/principal.ts';
import type { ApiKeyScope } from '#src/auth/definitions/api-key-scopes/api-key-scopes.ts';
import type { CharacterHue } from '#src/auth/definitions/character-hues/character-hues.ts';
import {
  ServiceAccountTakenError,
  ServicePrincipalNotStoredError,
} from '#src/auth/errors.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

export interface ServicePrincipalRecord {
  id: string;
  email: string;
  name: string;
  ownerUserId: string;
  workspaceId: string;
  benchId: string | null;
  agentName: string | null;
  description: string;
  hue: CharacterHue;
  scopes: ApiKeyScope[];
}

/** What a person may change on a stored account. `benchId` is `null` when a bench becomes a service. */
export interface ServicePrincipalChange {
  name: string;
  description: string;
  hue: CharacterHue;
  scopes: ApiKeyScope[];
  benchId: string | null;
}

export interface ServicePrincipalRepository {
  /** The principal's kind, or `null` when no principal has that id. */
  findKind(props: { id: string }): Promise<PrincipalKind | null>;
  /** Stores the `service` principal and its profile together, or neither. Rejects with `ServiceAccountTakenError` when the bench or agent already has one in that workspace. */
  create(record: ServicePrincipalRecord): Promise<ServicePrincipal>;
  /** `null` for an unknown id and for a person's id alike. Runs on `transaction` when given. */
  find(props: {
    id: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<ServicePrincipal | null>;
  /** The workspace's bench account for this bench id, whoever created it, or `null`. */
  findByBench(props: {
    workspaceId: string;
    benchId: string;
  }): Promise<ServicePrincipal | null>;
  /** The workspace's service principals, oldest first. */
  listInWorkspace(props: { workspaceId: string }): Promise<ServicePrincipal[]>;
  /** Replaces the account's name, description, colour, scopes and bench id together, or none of them. `null` when it didn't exist. */
  update(props: {
    id: string;
    change: ServicePrincipalChange;
  }): Promise<ServicePrincipal | null>;
  /** Replaces what the principal's keys may do. `false` when it didn't exist. */
  updateScopes(props: {
    id: string;
    scopes: readonly ApiKeyScope[];
  }): Promise<boolean>;
  /** Deletes the principal, its profile and its API keys. `false` when it didn't exist. */
  remove(props: { id: string }): Promise<boolean>;
}

/** Postgres's unique_violation, as node-postgres reports it under Drizzle's query error. */
const uniqueViolationSchema = z.object({
  cause: z.object({ code: z.literal('23505') }),
});

type ProfileRow = typeof serviceProfileTable.$inferSelect;
type PrincipalRow = Pick<
  typeof userTable.$inferSelect,
  'id' | 'email' | 'name'
>;

export class DrizzleServicePrincipalRepository implements ServicePrincipalRepository {
  private readonly database: Database;

  constructor(props: { database: Database }) {
    this.database = props.database;
  }

  async create(record: ServicePrincipalRecord): Promise<ServicePrincipal> {
    try {
      return await this.insert(record);
    } catch (cause) {
      if (uniqueViolationSchema.safeParse(cause).success) {
        throw new ServiceAccountTakenError({
          identifier: record.benchId ?? record.agentName ?? record.name,
        });
      }
      throw cause;
    }
  }

  async findKind(props: { id: string }): Promise<PrincipalKind | null> {
    const [row] = await this.database.system
      .select({ kind: userTable.kind })
      .from(userTable)
      .where(eq(userTable.id, props.id));
    return row?.kind ?? null;
  }

  async find(props: {
    id: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<ServicePrincipal | null> {
    const [row] = await this.select(props.transaction).where(
      eq(serviceProfileTable.principalId, props.id),
    );
    return row === undefined ? null : this.toServicePrincipal(row);
  }

  async findByBench(props: {
    workspaceId: string;
    benchId: string;
  }): Promise<ServicePrincipal | null> {
    const [row] = await this.select().where(
      and(
        eq(serviceProfileTable.workspaceId, props.workspaceId),
        eq(serviceProfileTable.benchId, props.benchId),
      ),
    );
    return row === undefined ? null : this.toServicePrincipal(row);
  }

  async update(props: {
    id: string;
    change: ServicePrincipalChange;
  }): Promise<ServicePrincipal | null> {
    const { change } = props;
    const updated = await this.database.system.transaction(
      async (transaction) => {
        const profiles = await transaction
          .update(serviceProfileTable)
          .set({
            description: change.description,
            hue: change.hue,
            scopes: change.scopes,
            benchId: change.benchId,
          })
          .where(eq(serviceProfileTable.principalId, props.id))
          .returning({ id: serviceProfileTable.principalId });
        if (profiles.length === 0) {
          return false;
        }

        await transaction
          .update(userTable)
          .set({ name: change.name })
          .where(eq(userTable.id, props.id));
        return true;
      },
    );
    return updated ? this.find({ id: props.id }) : null;
  }

  async updateScopes(props: {
    id: string;
    scopes: readonly ApiKeyScope[];
  }): Promise<boolean> {
    const updated = await this.database.system
      .update(serviceProfileTable)
      .set({ scopes: [...props.scopes] })
      .where(eq(serviceProfileTable.principalId, props.id))
      .returning({ id: serviceProfileTable.principalId });
    return updated.length > 0;
  }

  async listInWorkspace(props: {
    workspaceId: string;
  }): Promise<ServicePrincipal[]> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      this.select(tx)
        .where(eq(serviceProfileTable.workspaceId, props.workspaceId))
        .orderBy(
          asc(serviceProfileTable.createdAt),
          asc(serviceProfileTable.principalId),
        ),
    );
    return rows.map((row) => this.toServicePrincipal(row));
  }

  async remove(props: { id: string }): Promise<boolean> {
    const deleted = await this.database.system
      .delete(userTable)
      .where(and(eq(userTable.id, props.id), eq(userTable.kind, 'service')))
      .returning({ id: userTable.id });
    return deleted.length > 0;
  }

  private select(executor: DatabaseExecutor = this.database.system) {
    return executor
      .select({
        principal: {
          id: userTable.id,
          email: userTable.email,
          name: userTable.name,
        },
        profile: serviceProfileTable,
      })
      .from(serviceProfileTable)
      .innerJoin(userTable, eq(userTable.id, serviceProfileTable.principalId));
  }

  private toServicePrincipal(row: {
    principal: PrincipalRow;
    profile: ProfileRow;
  }): ServicePrincipal {
    return servicePrincipalSchema.parse({
      id: row.principal.id,
      email: row.principal.email,
      name: row.principal.name,
      ownerUserId: row.profile.ownerUserId,
      workspaceId: row.profile.workspaceId,
      benchId: row.profile.benchId,
      agentName: row.profile.agentName,
      description: row.profile.description,
      hue: row.profile.hue,
      scopes: row.profile.scopes,
      personal: row.profile.personal,
      createdAt: row.profile.createdAt.toISOString(),
    });
  }

  private async insert(
    record: ServicePrincipalRecord,
  ): Promise<ServicePrincipal> {
    return this.database.system.transaction(async (transaction) => {
      const [principal] = await transaction
        .insert(userTable)
        .values({
          id: record.id,
          name: record.name,
          email: record.email,
          kind: 'service',
        })
        .returning();

      const [profile] = await transaction
        .insert(serviceProfileTable)
        .values({
          principalId: record.id,
          ownerUserId: record.ownerUserId,
          workspaceId: record.workspaceId,
          benchId: record.benchId,
          agentName: record.agentName,
          description: record.description,
          hue: record.hue,
          scopes: record.scopes,
        })
        .returning();

      if (principal === undefined || profile === undefined) {
        throw new ServicePrincipalNotStoredError();
      }

      return this.toServicePrincipal({ principal, profile });
    });
  }
}
