import { and, eq, isNull, lt, or } from 'drizzle-orm';
import { z } from 'zod';

import type { DevicePlatform } from '#src/auth/contracts/device-token.ts';
import { DeviceTokenNotStoredError } from '#src/auth/errors.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { deviceTokenTable } from '#src/auth/repositories/device-tokens/device-tokens-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const repositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** A stored device token row. It holds the hash of the token, never the token. */
export interface DeviceTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  tokenStart: string;
  name: string;
  platform: DevicePlatform;
  createdAt: Date;
  lastUsedAt: Date | null;
  activeWorkspaceId: string | null;
}

export interface DeviceTokenRepository {
  /** Stores a new device token row and returns it. A hash that is already stored is refused. */
  insert(props: {
    userId: string;
    tokenHash: string;
    tokenStart: string;
    name: string;
    platform: DevicePlatform;
    activeWorkspaceId: string | null;
  }): Promise<DeviceTokenRecord>;
  /** Changes the workspace the phone acts in. Returns whether a row was changed. */
  setActiveWorkspace(props: {
    id: string;
    workspaceId: string;
  }): Promise<boolean>;
  /** The row whose token has this hash and whose owner is a person, or `null`. */
  findByHash(props: { tokenHash: string }): Promise<DeviceTokenRecord | null>;
  /** Sets `lastUsedAt` to `at` when it is null or older than `olderThan`. Returns whether it did. */
  touch(props: { id: string; at: Date; olderThan: Date }): Promise<boolean>;
  /** The person's rows, oldest first. */
  listFor(props: { userId: string }): Promise<DeviceTokenRecord[]>;
  /** Deletes the row when the person owns it. Returns whether a row was deleted. */
  deleteOwn(props: { userId: string; id: string }): Promise<boolean>;
  /** Deletes the row whose token has this hash. Returns whether a row was deleted. */
  deleteByHash(props: { tokenHash: string }): Promise<boolean>;
}

export class DrizzleDeviceTokenRepository implements DeviceTokenRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof repositoryPropsSchema>) {
    this.database = repositoryPropsSchema.parse(props).database;
  }

  async insert(props: {
    userId: string;
    tokenHash: string;
    tokenStart: string;
    name: string;
    platform: DevicePlatform;
    activeWorkspaceId: string | null;
  }): Promise<DeviceTokenRecord> {
    const [row] = await this.database.system
      .insert(deviceTokenTable)
      .values(props)
      .returning();
    if (row === undefined) {
      throw new DeviceTokenNotStoredError();
    }
    return row;
  }

  async setActiveWorkspace(props: {
    id: string;
    workspaceId: string;
  }): Promise<boolean> {
    const updated = await this.database.system
      .update(deviceTokenTable)
      .set({ activeWorkspaceId: props.workspaceId })
      .where(eq(deviceTokenTable.id, props.id))
      .returning({ id: deviceTokenTable.id });
    return updated.length > 0;
  }

  async findByHash(props: {
    tokenHash: string;
  }): Promise<DeviceTokenRecord | null> {
    const [found] = await this.database.system
      .select({ token: deviceTokenTable })
      .from(deviceTokenTable)
      .innerJoin(userTable, eq(userTable.id, deviceTokenTable.userId))
      .where(
        and(
          eq(deviceTokenTable.tokenHash, props.tokenHash),
          eq(userTable.kind, 'user'),
        ),
      )
      .limit(1);
    return found?.token ?? null;
  }

  async touch(props: {
    id: string;
    at: Date;
    olderThan: Date;
  }): Promise<boolean> {
    const updated = await this.database.system
      .update(deviceTokenTable)
      .set({ lastUsedAt: props.at })
      .where(
        and(
          eq(deviceTokenTable.id, props.id),
          or(
            isNull(deviceTokenTable.lastUsedAt),
            lt(deviceTokenTable.lastUsedAt, props.olderThan),
          ),
        ),
      )
      .returning({ id: deviceTokenTable.id });
    return updated.length > 0;
  }

  async listFor(props: { userId: string }): Promise<DeviceTokenRecord[]> {
    return this.database.system
      .select()
      .from(deviceTokenTable)
      .where(eq(deviceTokenTable.userId, props.userId))
      .orderBy(deviceTokenTable.createdAt, deviceTokenTable.id);
  }

  async deleteOwn(props: { userId: string; id: string }): Promise<boolean> {
    const deleted = await this.database.system
      .delete(deviceTokenTable)
      .where(
        and(
          eq(deviceTokenTable.userId, props.userId),
          eq(deviceTokenTable.id, props.id),
        ),
      )
      .returning({ id: deviceTokenTable.id });
    return deleted.length > 0;
  }

  async deleteByHash(props: { tokenHash: string }): Promise<boolean> {
    const deleted = await this.database.system
      .delete(deviceTokenTable)
      .where(eq(deviceTokenTable.tokenHash, props.tokenHash))
      .returning({ id: deviceTokenTable.id });
    return deleted.length > 0;
  }
}
