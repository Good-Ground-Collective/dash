import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { z } from 'zod';
import { IsolationCaller } from '#src/workspaces/__tests__/support/isolation/isolation-caller.ts';
import { IsolationServer } from '#src/workspaces/__tests__/support/isolation/isolation-server.ts';
import { BenchPairingSteps } from '#src/workspaces/__tests__/support/isolation/scenarios/bench-pairing-steps.ts';
import { CysChoicesInA } from '#src/workspaces/__tests__/support/isolation/scenarios/cys-choices-in-a.ts';
import { cyId } from '#src/workspaces/__tests__/support/isolation/world/isolation-side.ts';
import { IsolationWorld } from '#src/workspaces/__tests__/support/isolation/world/isolation-world.ts';

const databaseUrl = inject('databaseUrl');

/** Each case empties and refills every table, which can outlast the default limits when the whole suite runs at once. */
const limits = { testTimeout: 60_000, hookTimeout: 60_000 };
vi.setConfig(limits);
const benchSchema = z.array(z.object({ workspaceId: z.string() }));

let server: IsolationServer;
let world: IsolationWorld;
let caller: IsolationCaller;
/**
 * Known gaps, asserted as they are so that closing one has to change its test. Each is stored
 * for the person with no workspace, so what Cy chose while acting in A is there while Cy acts
 * in B. Nobody else sees it.
 */
let choices: CysChoicesInA;

beforeAll(async () => {
  if (databaseUrl === null) {
    return;
  }
  server = await IsolationServer.start({
    serverUrl: databaseUrl,
    name: 'dash_test_workspace_scenario_isolation',
  });
  world = new IsolationWorld({ database: server.database });
  caller = new IsolationCaller({ server, world });
}, 120_000);

afterAll(async () => {
  await server?.stop();
});

describe.skipIf(databaseUrl === null)('approving a bench pairing', () => {
  it.each(['bea', 'cy'] as const)(
    'pairs %s’s bench into B, even under a bench id A already has, and changes nothing in A',
    async (person) => {
      await world.reset();
      const { a, b } = world;
      const pairing = new BenchPairingSteps({ server, caller });
      const benchId = `${a.marker}-mac`;
      const before = await world.held(a);

      const paired = await pairing.pair({ person, benchId });

      expect(paired.statusCode, paired.body).toBe(200);
      const after = await world.held(a);
      expect(before.filter((row) => !after.includes(row))).toEqual([]);
      expect(
        after.filter(
          (row) =>
            !before.includes(row) &&
            (row.includes(a.idPrefix) || row.includes(a.workspaceId)),
        ),
      ).toEqual([]);
      const benches = await server.database.system.execute(
        `select workspace_id as "workspaceId" from service_profile where bench_id = '${benchId}' order by 1`,
      );
      expect(
        benchSchema.parse(benches.rows),
        JSON.stringify(benches.rows),
      ).toEqual([
        { workspaceId: a.workspaceId },
        { workspaceId: b.workspaceId },
      ]);
    },
  );

  it('pairs A’s own member’s bench under the same id', async () => {
    await world.reset();
    const pairing = new BenchPairingSteps({ server, caller });

    const paired = await pairing.pair({
      person: 'ada',
      benchId: `${world.a.marker}-mac`,
    });

    expect(paired.statusCode, paired.body).toBe(200);
  });
});

describe.skipIf(databaseUrl === null)('reading the connect status', () => {
  it('gives a person who is a plain member of both workspaces only B’s connections while they act in B', async () => {
    await world.reset();
    await server.database.system.execute(
      `update workspace_member set role = 'member' where user_id = '${cyId}'`,
    );

    const answered = await caller.request({
      person: 'cy',
      route: 'GET /integrations/github/connect',
      call: { url: '/integrations/github/connect' },
    });

    expect(answered.statusCode, answered.body).toBe(200);
    expect(IsolationCaller.names(answered.body, world.b)).toBe(true);
    expect(IsolationCaller.names(answered.body, world.a)).toBe(false);
  });
});

describe.skipIf(databaseUrl === null)('known gaps across one person', () => {
  beforeAll(async () => {
    await world.reset();
    choices = new CysChoicesInA({ server, world, caller });
    await choices.make();
  });

  it('shows in B the watched-check rule and override Cy made in A', async () => {
    const seen = await choices.seenFrom(
      'b',
      '/integrations/github/watched-checks',
    );

    expect(seen).toContain(choices.ruled);
    expect(seen).toContain(choices.overridden);
  });

  it('hides in B the review request Cy snoozed in A', async () => {
    expect(await choices.seenFrom('b', '/integrations/github/feed')).toContain(
      '"snoozedUntil":"2030-01-01T00:00:00.000Z"',
    );
  });
});

describe.skipIf(databaseUrl === null)('a Claude token Cy lent in A', () => {
  it('names A’s agent while Cy acts in A, and not while Cy acts in B', async () => {
    await world.reset();
    const lent = new CysChoicesInA({ server, world, caller });
    await lent.make();
    const tokens = '/api/claude-tokens';

    expect(await lent.seenFrom('a', tokens)).toContain(world.a.id(30));
    expect(await lent.seenFrom('b', tokens)).not.toContain(world.a.id(30));
  });
});
