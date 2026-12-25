import { createHash } from 'node:crypto';

import { generateRandomString } from 'better-auth/crypto';
import { z } from 'zod';

import {
  type DevicePlatform,
  type DeviceSummary,
  deviceSummarySchema,
  type IssuedDevice,
  issuedDeviceSchema,
  type VerifiedDevice,
  verifiedDeviceSchema,
} from '#src/auth/contracts/device-token.ts';
import {
  type DeviceTokenRecord,
  type DeviceTokenRepository,
  DrizzleDeviceTokenRepository,
} from '#src/auth/repositories/device-tokens/device-token-repository.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const tokenPrefix = 'dash_device_';
const secretLength = 40;
/** Characters of the secret kept after the prefix, to recognise a token by. */
const identifyingCharacters = 6;
const touchIntervalMilliseconds = 60 * 1000;

const deviceIdSchema = z.string().uuid();

const registryPropsSchema = z.object({
  tokens: z.custom<DeviceTokenRepository>(),
  now: z
    .custom<() => Date>()
    .default(() => () => new Date())
    .describe(
      'The time source for last_used_at and the one-minute touch window.',
    ),
});

export interface DeviceRegistry {
  /** Mints a token for the person's phone, starting in `workspaceId`, and stores its hash. The plaintext token is in the result and is never readable again. */
  issue(props: {
    personId: string;
    workspaceId: string | null;
    name: string;
    platform: DevicePlatform;
  }): Promise<IssuedDevice>;
  /** The device and person a presented token belongs to, or `null` for an unknown or malformed token. Records the use at most once a minute. */
  verify(props: { token: string }): Promise<VerifiedDevice | null>;
  /** Changes the workspace the device acts in. Returns whether there was such a device. */
  switchWorkspace(props: {
    deviceId: string;
    workspaceId: string;
  }): Promise<boolean>;
  /** The person's devices, oldest first, without any hash. */
  listFor(props: { personId: string }): Promise<DeviceSummary[]>;
  /** Deletes the device when the person owns it. Returns whether a device was deleted. */
  revoke(props: { personId: string; deviceId: string }): Promise<boolean>;
  /** Deletes the device a presented token belongs to, without recording a use. Returns whether a device was deleted. */
  signOut(props: { token: string }): Promise<boolean>;
}

/**
 * Keeps the bearer tokens that sign phones in. A token is `dash_device_` and 40 random
 * alphanumerics, shown once at issue; only its hash is stored, and a presented token is
 * found by that hash. Revoking deletes the row, so rows elsewhere may cascade from it.
 */
export class StoredDeviceRegistry implements DeviceRegistry {
  private readonly tokens: DeviceTokenRepository;
  private readonly now: () => Date;

  constructor(props: z.input<typeof registryPropsSchema>) {
    const parsed = registryPropsSchema.parse(props);
    this.tokens = parsed.tokens;
    this.now = parsed.now;
  }

  async issue(props: {
    personId: string;
    workspaceId: string | null;
    name: string;
    platform: DevicePlatform;
  }): Promise<IssuedDevice> {
    const token = `${tokenPrefix}${generateRandomString(secretLength, 'a-z', 'A-Z', '0-9')}`;
    const record = await this.tokens.insert({
      userId: props.personId,
      tokenHash: this.hash(token),
      tokenStart: token.slice(0, tokenPrefix.length + identifyingCharacters),
      name: props.name,
      platform: props.platform,
      activeWorkspaceId: props.workspaceId,
    });
    return issuedDeviceSchema.parse({ ...this.summarise(record), token });
  }

  async verify(props: { token: string }): Promise<VerifiedDevice | null> {
    if (!props.token.startsWith(tokenPrefix)) {
      return null;
    }

    const record = await this.tokens.findByHash({
      tokenHash: this.hash(props.token),
    });
    if (record === null) {
      return null;
    }

    const at = this.now();
    await this.tokens.touch({
      id: record.id,
      at,
      olderThan: new Date(at.getTime() - touchIntervalMilliseconds),
    });

    return verifiedDeviceSchema.parse({
      deviceId: record.id,
      personId: record.userId,
      workspaceId: record.activeWorkspaceId,
    });
  }

  async switchWorkspace(props: {
    deviceId: string;
    workspaceId: string;
  }): Promise<boolean> {
    return this.tokens.setActiveWorkspace({
      id: props.deviceId,
      workspaceId: props.workspaceId,
    });
  }

  async listFor(props: { personId: string }): Promise<DeviceSummary[]> {
    const records = await this.tokens.listFor({ userId: props.personId });
    return records.map((record) => this.summarise(record));
  }

  async revoke(props: {
    personId: string;
    deviceId: string;
  }): Promise<boolean> {
    if (!deviceIdSchema.safeParse(props.deviceId).success) {
      return false;
    }
    return this.tokens.deleteOwn({
      userId: props.personId,
      id: props.deviceId,
    });
  }

  async signOut(props: { token: string }): Promise<boolean> {
    if (!props.token.startsWith(tokenPrefix)) {
      return false;
    }
    return this.tokens.deleteByHash({ tokenHash: this.hash(props.token) });
  }

  private hash(token: string): string {
    return createHash('sha256').update(token).digest('base64url');
  }

  private summarise(record: DeviceTokenRecord): DeviceSummary {
    return deviceSummarySchema.parse({
      id: record.id,
      name: record.name,
      platform: record.platform,
      tokenStart: record.tokenStart,
      createdAt: record.createdAt,
      lastUsedAt: record.lastUsedAt,
    });
  }

  /** The registry over the Postgres device tokens. */
  static on(props: { database: Database }): StoredDeviceRegistry {
    return new StoredDeviceRegistry({
      tokens: new DrizzleDeviceTokenRepository({ database: props.database }),
    });
  }
}
