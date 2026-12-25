import { randomUUID } from 'node:crypto';

import type { DevicePlatform } from '#src/auth/contracts/device-token.ts';
import type {
  DeviceTokenRecord,
  DeviceTokenRepository,
} from '#src/auth/repositories/device-tokens/device-token-repository.ts';

/** Device tokens in memory, refusing a repeated hash as the unique index does. */
export class InMemoryDeviceTokenRepository implements DeviceTokenRepository {
  readonly rows: DeviceTokenRecord[] = [];

  async insert(props: {
    userId: string;
    tokenHash: string;
    tokenStart: string;
    name: string;
    platform: DevicePlatform;
    activeWorkspaceId: string | null;
  }): Promise<DeviceTokenRecord> {
    if (this.rows.some((row) => row.tokenHash === props.tokenHash)) {
      throw new TypeError('The token hash is already stored');
    }
    const row: DeviceTokenRecord = {
      id: randomUUID(),
      ...props,
      createdAt: new Date(),
      lastUsedAt: null,
    };
    this.rows.push(row);
    return row;
  }

  async setActiveWorkspace(props: {
    id: string;
    workspaceId: string;
  }): Promise<boolean> {
    const row = this.rows.find((candidate) => candidate.id === props.id);
    if (row === undefined) {
      return false;
    }
    row.activeWorkspaceId = props.workspaceId;
    return true;
  }

  async findByHash(props: {
    tokenHash: string;
  }): Promise<DeviceTokenRecord | null> {
    return this.rows.find((row) => row.tokenHash === props.tokenHash) ?? null;
  }

  async touch(props: {
    id: string;
    at: Date;
    olderThan: Date;
  }): Promise<boolean> {
    const row = this.rows.find((candidate) => candidate.id === props.id);
    if (
      row === undefined ||
      (row.lastUsedAt !== null && row.lastUsedAt >= props.olderThan)
    ) {
      return false;
    }
    row.lastUsedAt = props.at;
    return true;
  }

  async listFor(props: { userId: string }): Promise<DeviceTokenRecord[]> {
    return this.rows
      .filter((row) => row.userId === props.userId)
      .sort(
        (a, b) =>
          a.createdAt.getTime() - b.createdAt.getTime() ||
          a.id.localeCompare(b.id),
      );
  }

  async deleteOwn(props: { userId: string; id: string }): Promise<boolean> {
    const index = this.rows.findIndex(
      (row) => row.id === props.id && row.userId === props.userId,
    );
    if (index < 0) {
      return false;
    }
    this.rows.splice(index, 1);
    return true;
  }

  async deleteByHash(props: { tokenHash: string }): Promise<boolean> {
    const index = this.rows.findIndex(
      (row) => row.tokenHash === props.tokenHash,
    );
    if (index < 0) {
      return false;
    }
    this.rows.splice(index, 1);
    return true;
  }
}
