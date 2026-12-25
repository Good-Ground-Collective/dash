import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AmbiguousCloneStatus } from '#src/__tests__/support/fake-flight-rules/ambiguous-clone-status.js';
import { FakeFlightRules } from '#src/__tests__/support/fake-flight-rules/fake-flight-rules.js';
import {
  FlightRulesNotInstalledError,
  MissionStatusUnreadableError,
} from '#src/errors.js';
import {
  FlightRulesMissionSource,
  type MissionScopeRequest,
} from '#src/services/mission-status/flight-rules-mission-source.js';

let directory: string;
let request: MissionScopeRequest;
let fake: FakeFlightRules | undefined;

beforeEach(async () => {
  directory = await realpath(
    await mkdtemp(path.join(tmpdir(), 'flight-rules-source-')),
  );
  request = { kind: 'epic', id: '10', cwd: directory };
});

afterEach(async () => {
  await fake?.restorePath();
  fake = undefined;
  await rm(directory, { recursive: true, force: true });
});

describe('FlightRulesMissionSource reading a status', () => {
  it('runs flight-rules mission status in the mission directory and returns the snapshot', async () => {
    fake = await FakeFlightRules.install(directory);
    await fake.prints(FakeFlightRules.snapshot());

    const snapshot = await new FlightRulesMissionSource().read(request);

    expect(snapshot).toEqual(FakeFlightRules.snapshot());
    expect(await fake.calls()).toEqual([`${directory} mission status epic 10`]);
  });

  it('still returns the snapshot when flight-rules exits non-zero after printing it', async () => {
    fake = await FakeFlightRules.install(directory);
    await fake.prints(
      { ...FakeFlightRules.snapshot(), cycles: [['1', '2', '1']] },
      1,
    );

    const snapshot = await new FlightRulesMissionSource().read(request);

    expect(snapshot.cycles).toEqual([['1', '2', '1']]);
  });

  it('keeps an action Dash does not list, qualified ids, excludedBy, ticket repositories, the run and its bases', async () => {
    fake = await FakeFlightRules.install(directory);
    await fake.printsText(FakeFlightRules.printedFutureStatus());

    const snapshot = await new FlightRulesMissionSource().read(request);

    expect(snapshot).toEqual(FakeFlightRules.futureStatus());
    expect(snapshot.next).toEqual(['abandon', 'start']);
    expect(snapshot.inFlight[0]?.action).toBe('abandon');
    expect(snapshot.blocked[0]?.ticket.id).toHaveLength(148);
    expect(snapshot.run?.goAhead.trustedLogins).toEqual(['review-bot[bot]']);
    expect(snapshot.run?.settled[0]?.action).toBe('abandon');
    expect(snapshot.inFlight[0]?.excludedBy).toBeNull();
    expect(snapshot.inFlight[0]?.ticket.repository).toBe('example/gadgets');
    expect(snapshot.run?.goAhead.bases).toEqual({
      'example/gadgets': 'release/1.x',
      'example/widgets': 'main',
    });
  });

  it('reports a missing executable as not installed', async () => {
    fake = await FakeFlightRules.uninstalled(directory);

    await expect(
      new FlightRulesMissionSource().read(request),
    ).rejects.toBeInstanceOf(FlightRulesNotInstalledError);
  });

  it('does not mistake a vanished mission directory for a missing executable', async () => {
    fake = await FakeFlightRules.install(directory);

    await expect(
      new FlightRulesMissionSource().read({
        ...request,
        cwd: path.join(directory, 'gone'),
      }),
    ).rejects.toBeInstanceOf(MissionStatusUnreadableError);
  });
});

describe('FlightRulesMissionSource reading per-repository status', () => {
  it('keeps the repositories of a status, drops every clone path and redacts the local paths in its text', async () => {
    fake = await FakeFlightRules.install(directory);
    await fake.printsText(AmbiguousCloneStatus.printed());

    const snapshot = await new FlightRulesMissionSource().read(request);

    expect(JSON.stringify(snapshot)).not.toContain('clonePath');
    expect(JSON.stringify(snapshot)).not.toContain('/Users/example');
    expect(snapshot.awaitingHuman[0]?.repository).toBe('example/dash');
    expect(snapshot.awaitingHuman[0]?.reasons[0]?.detail).toBe(
      'example/dash has no single local clone: [local path], [local path]',
    );
    expect(snapshot.repositories).toEqual([
      {
        repository: 'example/dash',
        signals: 'unread',
        policyMode: null,
        warning:
          'example/dash has no single local clone: [local path], [local path]',
      },
    ]);
    expect(snapshot.warnings).toEqual([
      'could not look for a clone of example/api: open [local path]',
    ]);
  });
});

describe('FlightRulesMissionSource reading planned waves', () => {
  it('keeps the planned wave of open and finished items', async () => {
    fake = await FakeFlightRules.install(directory);
    const status = FakeFlightRules.futureStatus();
    const [open, finished] = status.inFlight;
    await fake.prints({
      ...status,
      counts: { ...status.counts, inFlight: 1, done: 1 },
      inFlight: [{ ...open!, plannedWave: 2 }],
      done: [
        {
          ...finished!,
          ticket: { ...finished!.ticket, status: 'done' },
          wave: 0,
          plannedWave: 0,
        },
      ],
    });

    const snapshot = await new FlightRulesMissionSource().read(request);

    expect(snapshot.inFlight[0]?.plannedWave).toBe(2);
    expect(snapshot.done[0]?.plannedWave).toBe(0);
  });
});

describe('FlightRulesMissionSource leaving no snapshot', () => {
  it.each([
    [
      'text from a flight-rules without the verb',
      'unknown command: mission',
      1,
    ],
    ['an empty answer', '', 0],
    ['JSON that is not a status', '{"v":1}', 0],
    [
      'a status of another version',
      JSON.stringify({ ...FakeFlightRules.snapshot(), v: 2 }),
      0,
    ],
  ])('for %s', async (_name, stdout, exitCode) => {
    fake = await FakeFlightRules.install(directory);
    await fake.printsText(stdout, exitCode);

    await expect(
      new FlightRulesMissionSource().read(request),
    ).rejects.toBeInstanceOf(MissionStatusUnreadableError);
  });

  it('for a run that outlasts its timeout', async () => {
    fake = await FakeFlightRules.install(directory);
    await fake.hangs();

    await expect(
      new FlightRulesMissionSource({ timeoutMs: 200 }).read(request),
    ).rejects.toThrow(/did not finish within 200 ms/);
  });

  it('for output past its cap', async () => {
    fake = await FakeFlightRules.install(directory);
    await fake.prints(FakeFlightRules.snapshot());

    await expect(
      new FlightRulesMissionSource({ maxOutputBytes: 64 }).read(request),
    ).rejects.toThrow(/more than 64 bytes/);
  });
});
