import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { BenchPairingWorld } from '#src/auth/__tests__/support/bench-pairing/bench-pairing-world.ts';

const databaseUrl = inject('databaseUrl');
let started: BenchPairingWorld | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    started = await BenchPairingWorld.start({
      serverUrl: databaseUrl,
      name: 'dash_test_bench_workspace',
    });
  }
});

afterAll(async () => {
  await started?.stop();
});

describe.skipIf(databaseUrl === null)('Pairing a bench in Postgres', () => {
  it('puts the bench in the workspace the approver’s sign-in is in', async () => {
    const world = BenchPairingWorld.required(started);
    const person = await world.signedInPerson();

    await world.pairBench({ person, benchId: 'mac-studio' });
    const stored = await world.database.orm.execute(
      sql`select p.workspace_id = s.active_workspace_id as same from service_profile p, session s`,
    );

    expect(stored.rows).toEqual([{ same: true }]);
  });
});
