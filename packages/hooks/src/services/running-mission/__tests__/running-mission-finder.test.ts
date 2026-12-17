import { mkdtempSync } from 'node:fs';
import { chmod, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HooksConfig } from '#src/config/hooks-config.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import { FileMissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import { FileSessionLedger } from '#src/services/session-ledger/session-ledger.js';
import { FlightRulesMarkerReader } from '#src/services/running-mission/flight-rules-marker-reader.js';
import { FlightRulesRunningMissionFinder } from '#src/services/running-mission/running-mission-finder.js';

class RecordingLog implements HookLog {
  readonly failures: unknown[] = [];
  readonly notices: string[] = [];

  failure(props: { cause: unknown }): void {
    this.failures.push(props.cause);
  }

  notice(props: { message: string }): void {
    this.notices.push(props.message);
  }
}

const sessionId = 'fb8583e4-97fb-4c10-83a9-5decbb6e3fe9';

let root: string;
let config: HooksConfig;
let store: FileMissionScopeStore;
let log: RecordingLog;
let service: FlightRulesRunningMissionFinder;

class Fixture {
  static markers(): string {
    return path.join(root, 'home', 'missions', 'markers');
  }

  static legacy(): string {
    return path.join(root, 'xdg', 'flight-rules', 'missions');
  }

  static markerFile(): string {
    return path.join(
      Fixture.markers(),
      FlightRulesMarkerReader.fileName({ harness: 'claude-code', sessionId }),
    );
  }

  static async writeMarker(
    directory: string,
    overrides: { id?: string } = {},
    id: string = sessionId,
    harness = 'claude-code',
  ): Promise<void> {
    await mkdir(directory, { recursive: true });
    await writeFile(
      path.join(
        directory,
        FlightRulesMarkerReader.fileName({ harness, sessionId: id }),
      ),
      JSON.stringify({
        v: 1,
        harness,
        sessionId: id,
        scope: 'epic',
        id: '352',
        startedAt: '2026-12-06T14:00:00Z',
        consecutiveBlocks: 0,
        ...overrides,
      }),
    );
  }

  static dashRecordFile(): string {
    return path.join(
      config.missionsDirectory,
      `${FileSessionLedger.fileStem(sessionId)}.json`,
    );
  }

  static async recordDashMission(id: string): Promise<void> {
    await store.record({
      sessionId,
      harness: 'claude-code',
      kind: 'initiative',
      id,
      cwd: '/work',
      startedAt: '2026-12-06T14:00:00.000Z',
    });
  }
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'running-mission-'));
  config = new HooksConfig({
    stateDirectory: path.join(root, 'state'),
    mailboxRoot: path.join(root, 'mailbox'),
    flightRulesHome: path.join(root, 'home'),
    flightRulesLegacyStateHome: path.join(root, 'xdg'),
  });
  store = new FileMissionScopeStore({ config });
  log = new RecordingLog();
  service = new FlightRulesRunningMissionFinder({
    config,
    dashRecords: store,
    log,
  });
});

afterEach(async () => {
  await chmod(path.dirname(Fixture.markers()), 0o700).catch(() => undefined);
  await chmod(Fixture.markers(), 0o700).catch(() => undefined);
  await chmod(Fixture.dashRecordFile(), 0o600).catch(() => undefined);
  await rm(root, { recursive: true, force: true });
});

describe('FlightRulesRunningMissionFinder reading flight-rules markers', () => {
  it('reports a started mission, and again when the same session id comes back after quitting or compaction', async () => {
    await Fixture.writeMarker(Fixture.markers());

    const expected = {
      sessionId,
      harness: 'claude-code',
      scope: 'epic',
      id: '352',
      startedAt: '2026-12-06T14:00:00Z',
    };

    expect(await service.find(sessionId)).toEqual(expected);
    expect(await service.find(sessionId)).toEqual(expected);
  });

  it('reports a codex session', async () => {
    await Fixture.writeMarker(Fixture.markers(), {}, 'codex-1', 'codex');

    expect((await service.find('codex-1'))?.harness).toBe('codex');
  });

  it('reports no mission and logs nothing once flight-rules removes the marker, though Dash still holds its own record', async () => {
    await Fixture.writeMarker(Fixture.markers());
    await Fixture.recordDashMission('1');
    await rm(Fixture.markerFile());

    expect(await service.find(sessionId)).toBeUndefined();
    expect(log.failures).toEqual([]);
    expect(log.notices).toEqual([]);
  });

  it('does not report a session that never started a mission while another does', async () => {
    await Fixture.writeMarker(Fixture.markers());

    expect(await service.find('other-session')).toBeUndefined();
  });

  it('finds a marker for a session id with characters flight-rules replaces', async () => {
    await Fixture.writeMarker(Fixture.markers(), {}, 'a/b c');

    expect((await service.find('a/b c'))?.sessionId).toBe('a/b c');
  });
});

describe('FlightRulesRunningMissionFinder reading the older folder', () => {
  it('reads the older folder when the new one holds no marker for the session', async () => {
    await mkdir(Fixture.markers(), { recursive: true });
    await Fixture.writeMarker(Fixture.legacy(), { id: '9' });

    expect((await service.find(sessionId))?.id).toBe('9');
  });

  it('reads the older folder alone and ignores Dash’s record', async () => {
    await Fixture.writeMarker(Fixture.legacy(), { id: '9' });
    await Fixture.recordDashMission('1');

    expect((await service.find(sessionId))?.id).toBe('9');
  });
});

describe('FlightRulesRunningMissionFinder reading damaged markers', () => {
  it.each([
    ['not JSON', 'oops'],
    ['an unknown version', JSON.stringify({ v: 2 })],
    [
      'another session’s id',
      JSON.stringify({
        v: 1,
        harness: 'claude-code',
        sessionId: 'someone-else',
        scope: 'epic',
        id: '1',
        startedAt: '2026-12-06T14:00:00Z',
      }),
    ],
  ])(
    'treats a marker with %s as no mission and logs it',
    async (_name, text) => {
      await mkdir(Fixture.markers(), { recursive: true });
      await Fixture.recordDashMission('1');
      await writeFile(
        path.join(
          Fixture.markers(),
          FlightRulesMarkerReader.fileName({
            harness: 'claude-code',
            sessionId,
          }),
        ),
        text,
      );

      expect(await service.find(sessionId)).toBeUndefined();
      expect(log.failures).toHaveLength(1);
      expect(log.notices).toEqual([]);
    },
  );

  it('treats a damaged marker in the older folder, with no new folder, as no mission and logs one failure', async () => {
    await mkdir(Fixture.legacy(), { recursive: true });
    await writeFile(
      path.join(
        Fixture.legacy(),
        FlightRulesMarkerReader.fileName({ harness: 'claude-code', sessionId }),
      ),
      'oops',
    );

    expect(await service.find(sessionId)).toBeUndefined();
    expect(log.failures).toHaveLength(1);
    expect(log.notices).toEqual([]);
  });
});

describe('FlightRulesRunningMissionFinder reading unreadable markers', () => {
  it.skipIf(process.getuid?.() === 0)(
    'treats an unreadable marker as no mission and logs it',
    async () => {
      await Fixture.writeMarker(Fixture.markers());
      await chmod(Fixture.markerFile(), 0o000);

      expect(await service.find(sessionId)).toBeUndefined();
      expect(log.failures).toHaveLength(1);
      expect(log.notices).toEqual([]);
    },
  );

  it.skipIf(process.getuid?.() === 0)(
    'treats a folder that cannot be inspected as no mission and logs one failure',
    async () => {
      await mkdir(Fixture.markers(), { recursive: true });
      await Fixture.recordDashMission('1');
      await chmod(path.dirname(Fixture.markers()), 0o000);

      expect(await service.find(sessionId)).toBeUndefined();
      expect(log.failures).toHaveLength(1);
      expect(log.notices).toEqual([]);
    },
  );
});

describe('FlightRulesRunningMissionFinder without flight-rules markers', () => {
  it('uses Dash’s own record when no marker folder exists', async () => {
    await Fixture.recordDashMission('4');

    expect(await service.find(sessionId)).toEqual({
      sessionId,
      harness: 'claude-code',
      scope: 'initiative',
      id: '4',
      startedAt: '2026-12-06T14:00:00.000Z',
    });
  });

  it('reports no mission and logs nothing when neither flight-rules nor Dash has a record', async () => {
    expect(await service.find(sessionId)).toBeUndefined();
    expect(log.failures).toEqual([]);
    expect(log.notices).toEqual([]);
  });
});

describe('FlightRulesRunningMissionFinder reading a damaged Dash record', () => {
  it.each([
    ['not JSON', 'oops'],
    ['failing the schema', JSON.stringify({ sessionId })],
    [
      'naming another session',
      JSON.stringify({
        sessionId: 'someone-else',
        harness: 'claude-code',
        kind: 'epic',
        id: '1',
        cwd: '/work',
        startedAt: '2026-12-06T14:00:00.000Z',
      }),
    ],
  ])(
    'treats a Dash record %s as no mission and logs one failure',
    async (_name, text) => {
      await Fixture.recordDashMission('1');
      await writeFile(Fixture.dashRecordFile(), text);

      expect(await service.find(sessionId)).toBeUndefined();
      expect(log.failures).toHaveLength(1);
      expect(log.notices).toEqual([]);
    },
  );

  it.skipIf(process.getuid?.() === 0)(
    'treats an unreadable Dash record as no mission and logs one failure',
    async () => {
      await Fixture.recordDashMission('1');
      await chmod(Fixture.dashRecordFile(), 0o000);

      expect(await service.find(sessionId)).toBeUndefined();
      expect(log.failures).toHaveLength(1);
      expect(log.notices).toEqual([]);
    },
  );

  it('still skips a damaged Dash record silently when listing', async () => {
    await Fixture.recordDashMission('1');
    await writeFile(Fixture.dashRecordFile(), 'oops');

    expect(await store.list()).toEqual([]);
  });
});

describe('FlightRulesRunningMissionFinder with an unpointed config', () => {
  it('uses Dash’s record when the config does not point at flight-rules', async () => {
    const unpointed = new HooksConfig({
      stateDirectory: path.join(root, 'state'),
      mailboxRoot: path.join(root, 'mailbox'),
    });
    await Fixture.recordDashMission('4');

    const found = await new FlightRulesRunningMissionFinder({
      config: unpointed,
      dashRecords: store,
      log,
    }).find(sessionId);

    expect(found?.id).toBe('4');
  });
});
