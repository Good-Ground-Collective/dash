import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import {
  benchIds,
  BenchRecordsDatabase,
} from '#src/benches/__tests__/support/bench-records-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: BenchRecordsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await BenchRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_bench_command_repository',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

/** Calls to the repository as the tests make them. */
class Commands {
  /** When the tests' requests are made, unless a test says otherwise. */
  static readonly REQUESTED_AT = new Date('2026-11-30T12:00:00.000Z');

  /** A request at `REQUESTED_AT` that nothing counts as abandoned, unless `abandonedBefore` says when. */
  static ask(
    harnessId: string,
    principalId: string = benchIds.studioMac,
    times: { requestedAt?: Date; abandonedBefore?: Date } = {},
  ) {
    return {
      workspaceId: foundingWorkspaceId,
      principalId,
      harnessId,
      requestedByUserId: benchIds.owner,
      requestedAt: times.requestedAt ?? Commands.REQUESTED_AT,
      abandonedBefore: times.abandonedBefore ?? new Date(0),
    };
  }

  /** `minutes` after the tests' requests are made. */
  static later(minutes: number): Date {
    return new Date(Commands.REQUESTED_AT.getTime() + minutes * 60 * 1000);
  }

  static ending(commandId: string, harnessId: string) {
    return {
      workspaceId: foundingWorkspaceId,
      principalId: benchIds.studioMac,
      commandId,
      harnessId,
      ending: 'succeeded' as const,
      exitStatus: 0,
      outputTail: 'Updated',
      versionAfter: '2.2.0',
      completedAt: new Date('2026-11-30T12:05:00.000Z'),
    };
  }
}

const withDatabase = describe.skipIf(databaseUrl === null);

withDatabase('DrizzleBenchCommandRepository requests', () => {
  it('keeps one unfinished update per harness and bench, answering the existing one when asked again', async () => {
    const { commands } = BenchRecordsDatabase.required(store);

    const first = await commands.request(Commands.ask('claude-code'));
    const again = await commands.request(Commands.ask('claude-code'));
    const otherHarness = await commands.request(Commands.ask('codex'));
    const otherBench = await commands.request(
      Commands.ask('claude-code', benchIds.otherMac),
    );

    expect(first.status).toBe('pending');
    expect(again.commandId).toBe(first.commandId);
    expect(
      new Set([first.commandId, otherHarness.commandId, otherBench.commandId])
        .size,
    ).toBe(3);
  });

  it('answers the most recent update of each harness', async () => {
    const { commands } = BenchRecordsDatabase.required(store);
    const old = await commands.request(Commands.ask('claude-code'));
    await commands.complete({
      ...Commands.ending(old.commandId, 'claude-code'),
      ending: 'failed',
    });
    const latest = await commands.request(
      Commands.ask('claude-code', benchIds.studioMac, {
        requestedAt: Commands.later(10),
      }),
    );
    const codex = await commands.request(Commands.ask('codex'));

    const found = await commands.latestPerHarness({
      workspaceId: foundingWorkspaceId,
      principalId: benchIds.studioMac,
    });

    expect(found.map((command) => command.commandId).sort()).toEqual(
      [latest.commandId, codex.commandId].sort(),
    );
  });
});

withDatabase('DrizzleBenchCommandRepository abandoned requests', () => {
  it.each(['pending', 'running'] as const)(
    'ends a %s update requested before the cutoff and records the new request in its place',
    async (status) => {
      const { commands } = BenchRecordsDatabase.required(store);
      const stale = await commands.request(Commands.ask('claude-code'));
      if (status === 'running') {
        await commands.claimUnfinished({
          workspaceId: foundingWorkspaceId,
          principalId: benchIds.studioMac,
        });
      }

      const fresh = await commands.request(
        Commands.ask('claude-code', benchIds.studioMac, {
          requestedAt: Commands.later(180),
          abandonedBefore: Commands.later(60),
        }),
      );
      const latest = await commands.latestPerHarness({
        workspaceId: foundingWorkspaceId,
        principalId: benchIds.studioMac,
      });

      expect(fresh.commandId).not.toBe(stale.commandId);
      expect(fresh).toMatchObject({
        status: 'pending',
        requestedAt: Commands.later(180).toISOString(),
      });
      expect(latest.map((command) => command.commandId)).toEqual([
        fresh.commandId,
      ]);
      await expect(
        commands.complete(Commands.ending(stale.commandId, 'claude-code')),
      ).resolves.toBeNull();
    },
  );

  it('refuses a new request over an update requested at or after the cutoff, answering the one in progress', async () => {
    const { commands } = BenchRecordsDatabase.required(store);
    const inProgress = await commands.request(Commands.ask('claude-code'));

    const atCutoff = await commands.request(
      Commands.ask('claude-code', benchIds.studioMac, {
        requestedAt: Commands.later(120),
        abandonedBefore: Commands.REQUESTED_AT,
      }),
    );
    const insideCutoff = await commands.request(
      Commands.ask('claude-code', benchIds.studioMac, {
        requestedAt: Commands.later(119),
        abandonedBefore: Commands.later(-1),
      }),
    );

    expect([atCutoff.commandId, insideCutoff.commandId]).toEqual([
      inProgress.commandId,
      inProgress.commandId,
    ]);
    expect(atCutoff).toMatchObject({
      status: 'pending',
      requestedAt: Commands.REQUESTED_AT.toISOString(),
    });
  });
});

withDatabase('DrizzleBenchCommandRepository claiming', () => {
  it('marks pending updates running when claimed and hands them over again until they end', async () => {
    const { commands } = BenchRecordsDatabase.required(store);
    const first = await commands.request(Commands.ask('claude-code'));
    const second = await commands.request(Commands.ask('codex'));
    await commands.request(Commands.ask('claude-code', benchIds.otherMac));

    const claimed = await commands.claimUnfinished({
      workspaceId: foundingWorkspaceId,
      principalId: benchIds.studioMac,
    });
    await commands.complete(Commands.ending(first.commandId, 'claude-code'));
    const afterOne = await commands.claimUnfinished({
      workspaceId: foundingWorkspaceId,
      principalId: benchIds.studioMac,
    });

    expect(
      claimed.map((command) => [command.commandId, command.status]),
    ).toEqual([
      [first.commandId, 'running'],
      [second.commandId, 'running'],
    ]);
    expect(afterOne.map((command) => command.commandId)).toEqual([
      second.commandId,
    ]);
  });
});

withDatabase('DrizzleBenchCommandRepository endings', () => {
  it('ends an unfinished update once, with what the bench reported', async () => {
    const { commands } = BenchRecordsDatabase.required(store);
    const asked = await commands.request(Commands.ask('claude-code'));

    const ended = await commands.complete(
      Commands.ending(asked.commandId, 'claude-code'),
    );
    const repeated = await commands.complete(
      Commands.ending(asked.commandId, 'claude-code'),
    );

    expect(repeated).toBeNull();
    expect(ended).toMatchObject({
      status: 'succeeded',
      exitStatus: 0,
      outputTail: 'Updated',
      versionAfter: '2.2.0',
      completedAt: '2026-11-30T12:05:00.000Z',
    });
  });

  it('ends an update only for the right bench and harness, and lets the harness be asked for again once it ended', async () => {
    const { commands } = BenchRecordsDatabase.required(store);
    const asked = await commands.request(Commands.ask('claude-code'));

    const wrongHarness = await commands.complete(
      Commands.ending(asked.commandId, 'codex'),
    );
    const wrongBench = await commands.complete({
      ...Commands.ending(asked.commandId, 'claude-code'),
      workspaceId: foundingWorkspaceId,
      principalId: benchIds.otherMac,
    });
    await commands.complete(Commands.ending(asked.commandId, 'claude-code'));
    const next = await commands.request(Commands.ask('claude-code'));

    expect([wrongHarness, wrongBench]).toEqual([null, null]);
    expect(next.commandId).not.toBe(asked.commandId);
  });
});
