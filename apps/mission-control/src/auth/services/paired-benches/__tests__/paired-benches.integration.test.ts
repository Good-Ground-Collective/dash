import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { z } from 'zod';

import type { BenchPairingPerson } from '#src/auth/__tests__/support/bench-pairing/bench-pairing-person.ts';
import { BenchPairingWorld } from '#src/auth/__tests__/support/bench-pairing/bench-pairing-world.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { DrizzleWorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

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
    const stored = await world.database.system.execute(
      sql`select p.workspace_id = s.active_workspace_id as same from service_profile p, session s`,
    );

    expect(stored.rows).toEqual([{ same: true }]);
  });
});

const idRowsSchema = z.array(z.object({ id: z.string() })).length(1);
const benchRowsSchema = z.array(
  z.object({ workspaceId: z.string(), principalId: z.string() }),
);

/** The signed-in person, who works in the workspace setup made and can move to a second one. */
class TwoWorkspaces {
  static async start() {
    const world = BenchPairingWorld.required(started);
    const person = await world.signedInPerson();
    const rows = await world.database.system.execute(
      sql`select id from "user" where kind <> 'service'`,
    );
    const userId = idRowsSchema.parse(rows.rows)[0]?.id ?? '';
    const other = await new DrizzleWorkspaceRepository({
      database: world.database,
    }).create({ name: 'Another workspace', ownerUserId: userId });
    return { world, person, userId, otherWorkspaceId: other.id };
  }

  static async moveTo(
    world: BenchPairingWorld,
    person: BenchPairingPerson,
    workspaceId: string,
  ): Promise<void> {
    await world.auth.identity.switchWorkspace({
      headers: new Headers({ cookie: person.browser.cookieHeader() }),
      workspaceId,
    });
  }

  static async benches(world: BenchPairingWorld, benchId: string) {
    const rows = await world.database.system.execute(
      sql`select workspace_id as "workspaceId", principal_id as "principalId" from service_profile where bench_id = ${benchId}`,
    );
    return benchRowsSchema.parse(rows.rows);
  }
}

describe.skipIf(databaseUrl === null)('Pairing across workspaces', () => {
  it('leaves a Personal bench Personal when its pairer pairs it again', async () => {
    const world = BenchPairingWorld.required(started);
    const person = await world.signedInPerson();
    await world.pairBench({ person, benchId: 'mac-studio' });
    await world.database.system.execute(
      sql`update service_profile set personal = true where bench_id = 'mac-studio'`,
    );

    const again = await world.pairBench({ person, benchId: 'mac-studio' });

    const stored = await world.database.system.execute(
      sql`select personal from service_profile where bench_id = 'mac-studio'`,
    );
    expect(again.paired.rotated).toBe(true);
    expect(stored.rows).toEqual([{ personal: true }]);
  });

  it('lets two workspaces each hold a bench with one id, leaving the first key working', async () => {
    const { world, person, otherWorkspaceId } = await TwoWorkspaces.start();
    const first = await world.pairBench({ person, benchId: 'mac-studio' });
    await TwoWorkspaces.moveTo(world, person, otherWorkspaceId);

    const second = await world.pairBench({ person, benchId: 'mac-studio' });

    expect(second.paired.rotated).toBe(false);
    for (const { paired } of [first, second]) {
      await expect(
        world.authenticate({ key: paired.apiKey, scope: 'heartbeat:write' }),
      ).resolves.toBeUndefined();
    }
    const benches = await TwoWorkspaces.benches(world, 'mac-studio');
    expect(new Set(benches.map((bench) => bench.workspaceId)).size).toBe(2);
  });

  it('pairs into the workspace of the approval, wherever the approver has moved since', async () => {
    const { world, person, otherWorkspaceId } = await TwoWorkspaces.start();
    const pairing = await world.startPairing();
    await person.approve({ userCode: pairing.userCode, benchId: 'mac-studio' });
    await TwoWorkspaces.moveTo(world, person, otherWorkspaceId);

    await pairing.outcome;

    const [bench] = await TwoWorkspaces.benches(world, 'mac-studio');
    expect(bench?.workspaceId).not.toBe(otherWorkspaceId);
  });
});

describe.skipIf(databaseUrl === null)(
  'Pairing a bench id a colleague holds',
  () => {
    it.each([
      { where: 'the same workspace', status: 409 },
      { where: 'another workspace', status: 200 },
    ])('answers $status when it is in $where', async ({ where, status }) => {
      const { world, person, userId, otherWorkspaceId } =
        await TwoWorkspaces.start();
      const colleague = crypto.randomUUID();
      await world.database.system.execute(
        sql`insert into "user" (id, name, email) values (${colleague}, 'Linus', 'linus@example.com')`,
      );

      const rows = await world.database.system.execute(
        sql`select workspace_id as id from workspace_member where user_id = ${userId} and workspace_id <> ${otherWorkspaceId}`,
      );
      const approving = idRowsSchema.parse(rows.rows)[0]?.id ?? '';

      const theirs = crypto.randomUUID();
      await new DrizzleServicePrincipalRepository({
        database: world.database,
      }).create({
        id: theirs,
        email: `svc-${theirs}@service.invalid`,
        name: 'mac-studio',
        ownerUserId: colleague,
        workspaceId:
          where === 'the same workspace' ? approving : otherWorkspaceId,
        benchId: 'mac-studio',
        agentName: null,
        description: 'A colleague’s bench',
        hue: 'neutral',
        scopes: ['heartbeat:write'],
      });

      const pairing = await world.startPairing();

      const approved = await person.approve({
        userCode: pairing.userCode,
        benchId: 'mac-studio',
      });

      expect(approved.status).toBe(status);
      if (approved.ok) {
        await pairing.outcome;
      } else {
        await person.deny(pairing.userCode);
        await expect(pairing.outcome).rejects.toThrow('access_denied');
      }
      const benches = await TwoWorkspaces.benches(world, 'mac-studio');
      expect(benches).toContainEqual({
        workspaceId: expect.any(String),
        principalId: theirs,
      });
      expect(benches).toHaveLength(status === 409 ? 1 : 2);
    });
  },
);
