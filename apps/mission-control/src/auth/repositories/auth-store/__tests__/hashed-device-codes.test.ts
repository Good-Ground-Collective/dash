import { createHash } from 'node:crypto';

import type { BetterAuthOptions, DBAdapter } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { deviceAuthorization } from 'better-auth/plugins/device-authorization';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { HashedDeviceCodes } from '#src/auth/repositories/auth-store/hashed-device-codes.ts';

const rawCode = 'invented-device-code-for-tests';
const sha256 = createHash('sha256').update(rawCode).digest('base64url');

type Tables = Parameters<typeof memoryAdapter>[0];

const options: BetterAuthOptions = { plugins: [deviceAuthorization()] };

const storedSchema = z.object({ deviceCode: z.string(), userCode: z.string() });

class Fixture {
  readonly tables: Tables = {
    deviceCode: [],
  };
  readonly hashed: DBAdapter;

  constructor() {
    this.hashed = new HashedDeviceCodes().wrap(
      memoryAdapter(this.tables)(options),
    );
  }

  async createRequest(): Promise<void> {
    await this.hashed.create({
      model: 'deviceCode',
      data: {
        deviceCode: rawCode,
        userCode: 'ABCD-EFGH',
        expiresAt: new Date(Date.now() + 60_000),
        status: 'pending',
      },
    });
  }
}

describe('HashedDeviceCodes', () => {
  it('stores the hash of the code, never the code', async () => {
    const fixture = new Fixture();

    await fixture.createRequest();

    const [stored] = fixture.tables['deviceCode'] ?? [];
    expect(storedSchema.parse(stored)).toEqual({
      deviceCode: sha256,
      userCode: 'ABCD-EFGH',
    });
    expect(JSON.stringify(fixture.tables)).not.toContain(rawCode);
  });

  it('finds the hashed row by the raw code', async () => {
    const fixture = new Fixture();
    await fixture.createRequest();

    const found = await fixture.hashed.findOne({
      model: 'deviceCode',
      where: [{ field: 'deviceCode', value: rawCode }],
    });

    expect(storedSchema.parse(found).userCode).toBe('ABCD-EFGH');
  });

  it('does not find an unknown code, nor the stored hash itself', async () => {
    const fixture = new Fixture();
    await fixture.createRequest();

    const unknown = await fixture.hashed.findOne({
      model: 'deviceCode',
      where: [{ field: 'deviceCode', value: 'some-other-code' }],
    });
    const byHash = await fixture.hashed.findOne({
      model: 'deviceCode',
      where: [{ field: 'deviceCode', value: sha256 }],
    });

    expect(unknown).toBeNull();
    expect(byHash).toBeNull();
  });

  it('still finds the row by its user code, unhashed', async () => {
    const fixture = new Fixture();
    await fixture.createRequest();

    const found = await fixture.hashed.findOne({
      model: 'deviceCode',
      where: [{ field: 'userCode', value: 'ABCD-EFGH' }],
    });

    expect(found).not.toBeNull();
  });
});

describe('HashedDeviceCodes writes and clauses', () => {
  it('finds the hashed row by an in clause of raw codes', async () => {
    const fixture = new Fixture();
    await fixture.createRequest();

    const found = await fixture.hashed.findMany({
      model: 'deviceCode',
      where: [{ field: 'deviceCode', operator: 'in', value: [rawCode] }],
    });

    expect(found).toHaveLength(1);
  });

  it('hashes a code created inside a transaction', async () => {
    const fixture = new Fixture();

    await fixture.hashed.transaction(async (trx) =>
      trx.create({
        model: 'deviceCode',
        data: {
          deviceCode: rawCode,
          userCode: 'ABCD-EFGH',
          expiresAt: new Date(Date.now() + 60_000),
          status: 'pending',
        },
      }),
    );

    const [stored] = fixture.tables['deviceCode'] ?? [];
    expect(storedSchema.parse(stored).deviceCode).toBe(sha256);
    expect(JSON.stringify(fixture.tables)).not.toContain(rawCode);
  });

  it('stores the hash of a code set by an update', async () => {
    const fixture = new Fixture();
    await fixture.createRequest();
    const newCode = 'another-invented-device-code';

    await fixture.hashed.update({
      model: 'deviceCode',
      where: [{ field: 'deviceCode', value: rawCode }],
      update: { deviceCode: newCode },
    });

    const [stored] = fixture.tables['deviceCode'] ?? [];
    expect(storedSchema.parse(stored).deviceCode).toBe(
      createHash('sha256').update(newCode).digest('base64url'),
    );
    expect(JSON.stringify(fixture.tables)).not.toContain(newCode);
  });

  it('leaves other models alone', async () => {
    const tables: Tables = { session: [] };
    const adapter = new HashedDeviceCodes().wrap(
      memoryAdapter(tables)(options),
    );

    await adapter.create({
      model: 'session',
      data: { token: rawCode, userId: 'u', expiresAt: new Date() },
    });

    expect(JSON.stringify(tables)).toContain(rawCode);
  });
});
