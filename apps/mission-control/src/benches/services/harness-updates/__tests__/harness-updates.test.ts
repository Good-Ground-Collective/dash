import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { beforeEach, describe, expect, it } from 'vitest';

import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import { InMemoryBenchCommands } from '#src/benches/__tests__/support/in-memory-bench-commands.ts';
import { InMemoryBenchRecords } from '#src/benches/__tests__/support/in-memory-bench-records.ts';
import { benchCommandAbandonedAfterMilliseconds } from '#src/benches/definitions/bench-command-statuses/bench-command-statuses.ts';
import { OwnedHarnessUpdates } from '#src/benches/services/harness-updates/harness-updates.ts';

const ownerUserId = '00000000-0000-4000-8000-0000000000a1';
const studioMac: ServicePrincipal = {
  id: '00000000-0000-4000-8000-0000000000b1',
  email: 'svc-00000000-0000-4000-8000-0000000000b1@service.invalid',
  name: 'Studio Mac',
  ownerUserId,
  workspaceId: foundingWorkspaceId,
  benchId: 'studio-mac',
  agentName: null,
  description: '',
  hue: 'neutral',
  scopes: ['bench:harness-update'],
  createdAt: '2026-11-01T00:00:00.000Z',
  personal: false,
};
const firstAskedAt = new Date('2026-11-30T12:00:00.000Z');

let clock: Date;
let commands: InMemoryBenchCommands;
let updates: OwnedHarnessUpdates;

beforeEach(async () => {
  clock = firstAskedAt;
  commands = new InMemoryBenchCommands();
  const records = new InMemoryBenchRecords();
  records.addBench({
    principalId: studioMac.id,
    workspaceId: studioMac.workspaceId,
    benchId: 'studio-mac',
    name: studioMac.name,
  });
  await records.update({
    principalId: studioMac.id,
    reportedAt: firstAskedAt,
    change: { harnesses: { harnesses: [{ id: 'codex', version: '0.40.0' }] } },
  });
  updates = new OwnedHarnessUpdates({
    principals: { listInWorkspace: async () => [studioMac] },
    states: records,
    commands,
    versions: { latest: async () => ({}) },
    now: () => clock,
  });
});

class Asks {
  /** Asks for a Codex update on `studio-mac` with the clock at `at`. */
  static async codexAt(at: Date) {
    clock = at;
    return updates.request({
      workspaceId: studioMac.workspaceId,
      requestedByUserId: ownerUserId,
      benchId: 'studio-mac',
      harnessId: 'codex',
    });
  }

  /** `milliseconds` after the first ask. */
  static after(milliseconds: number): Date {
    return new Date(firstAskedAt.getTime() + milliseconds);
  }
}

describe('OwnedHarnessUpdates abandoned requests', () => {
  it('stamps a request with its clock, so the cutoff is measured against the same clock', async () => {
    const asked = await Asks.codexAt(firstAskedAt);

    expect(asked.requestedAt).toBe(firstAskedAt.toISOString());
  });

  it('answers the update in progress up to the cutoff', async () => {
    const first = await Asks.codexAt(firstAskedAt);

    const atCutoff = await Asks.codexAt(
      Asks.after(benchCommandAbandonedAfterMilliseconds),
    );

    expect(atCutoff.commandId).toBe(first.commandId);
    expect(atCutoff.status).toBe('pending');
  });

  it('ends an update older than the cutoff as unanswered and records the new request in its place', async () => {
    const first = await Asks.codexAt(firstAskedAt);
    await commands.claimUnfinished({ principalId: studioMac.id });

    const replacedAt = Asks.after(benchCommandAbandonedAfterMilliseconds + 1);
    const replacement = await Asks.codexAt(replacedAt);

    expect(replacement.commandId).not.toBe(first.commandId);
    expect(replacement).toMatchObject({
      status: 'pending',
      requestedAt: replacedAt.toISOString(),
    });
    expect(
      commands.stored.find(
        (command) => command.record.commandId === first.commandId,
      )?.record,
    ).toMatchObject({
      status: 'failed',
      outputTail: 'The bench never answered this update.',
      completedAt: replacedAt.toISOString(),
    });
  });
});
