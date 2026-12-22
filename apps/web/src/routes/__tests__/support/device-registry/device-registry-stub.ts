import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const seedSchema = z.object({
  devices: z
    .array(
      z.object({
        name: z.string(),
        platform: z.string().default('ios'),
        lastUsedAt: z.string().nullable().default(null),
      }),
    )
    .optional(),
  listFails: z.boolean().optional(),
  remove: z
    .string()
    .describe('A device to drop, as if it were revoked elsewhere')
    .optional(),
});
const revokeSchema = z.object({ deviceId: z.string() });

interface StubDevice {
  id: string;
  name: string;
  platform: string;
  tokenStart: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface DeviceRegistryReply {
  status: number;
  body: object;
}

/**
 * Mission Control's `/device-tokens/{list,revoke}` for one person.
 * No web flow creates a device, so `POST /__stub/device-tokens` seeds them,
 * and can make the list fail.
 * A `remove` name drops that device, as if it were revoked elsewhere.
 * Revoking needs a fresh sign-in, as it does there.
 */
export class DeviceRegistryStub {
  private readonly stale: () => boolean;
  private devices: StubDevice[] = [];
  private listFails = false;

  constructor(props: {
    /** True while the session is too old to revoke. */
    stale: () => boolean;
  }) {
    this.stale = props.stale;
  }

  reset(): void {
    this.devices = [];
    this.listFails = false;
  }

  /** The seeding hook, or `null` for any other path. It needs no session. */
  seed(props: { path: string; body: string }): DeviceRegistryReply | null {
    if (props.path !== '/__stub/device-tokens') return null;

    const seeded = seedSchema.parse(JSON.parse(props.body || '{}'));
    this.listFails = seeded.listFails ?? this.listFails;
    this.devices = this.devices.filter(
      (device) => device.name !== seeded.remove,
    );
    if (seeded.devices !== undefined) {
      this.devices = seeded.devices.map((device, index) => ({
        id: randomUUID(),
        name: device.name,
        platform: device.platform,
        tokenStart: `dash_dev_${index}`,
        createdAt: new Date(Date.UTC(2026, 10, 1 + index)).toISOString(),
        lastUsedAt: device.lastUsedAt,
      }));
    }
    return { status: 200, body: { devices: this.devices.length } };
  }

  /** Device paths for a signed-in person, or `null` for any other. */
  route(props: { path: string; body: string }): DeviceRegistryReply | null {
    switch (props.path) {
      case '/device-tokens/list':
        return this.listFails
          ? DeviceRegistryStub.fail(503, 'UNAVAILABLE')
          : { status: 200, body: { devices: this.devices } };
      case '/device-tokens/revoke':
        return this.stale()
          ? DeviceRegistryStub.fail(403, 'SESSION_NOT_FRESH')
          : this.revoke(props.body);
      default:
        return null;
    }
  }

  private revoke(body: string): DeviceRegistryReply {
    const { deviceId } = revokeSchema.parse(JSON.parse(body || '{}'));
    if (!this.devices.some((device) => device.id === deviceId)) {
      return DeviceRegistryStub.fail(404, 'DEVICE_NOT_FOUND');
    }
    this.devices = this.devices.filter((device) => device.id !== deviceId);
    return { status: 200, body: { success: true } };
  }

  private static fail(status: number, code: string): DeviceRegistryReply {
    return { status, body: { code, message: code } };
  }
}
