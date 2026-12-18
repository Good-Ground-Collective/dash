import { mkdtempSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HooksConfig } from '#src/config/hooks-config.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import type { MissionScopeRecord } from '#src/services/mission-scope/mission-scope-record.js';
import { FileMissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import { SessionMission } from '#src/services/mission-scope/session-mission.js';
import { FileSessionLedger } from '#src/services/session-ledger/session-ledger.js';

const record: MissionScopeRecord = {
  sessionId: 'session-1',
  harness: 'claude-code',
  kind: 'epic',
  id: '979',
  cwd: '/work/dash',
  startedAt: '2026-12-05T10:00:00.000Z',
};

let directory: string;
let config: HooksConfig;
let store: FileMissionScopeStore;
let missions: SessionMission;

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'session-mission-'));
  config = new HooksConfig({
    stateDirectory: directory,
    mailboxRoot: path.join(directory, 'mailbox'),
  });
  store = new FileMissionScopeStore({ config });
  missions = new SessionMission({
    store,
    log: new FileHookLog({ logPath: config.logPath }),
  });
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('SessionMission', () => {
  it('gives the record of the session', async () => {
    await store.record(record);

    expect(
      await missions.current({ sessionId: 'session-1', event: 'recall' }),
    ).toEqual(record);
  });

  it('gives nothing, and logs nothing, when the session has no record', async () => {
    expect(
      await missions.current({ sessionId: 'session-1', event: 'recall' }),
    ).toBeUndefined();
    await expect(readFile(config.logPath, 'utf8')).rejects.toThrow();
  });

  it('gives nothing and logs under the event when the record is unreadable', async () => {
    await store.record(record);
    await writeFile(
      path.join(
        config.missionsDirectory,
        `${FileSessionLedger.fileStem('session-1')}.json`,
      ),
      '{ not json',
    );

    expect(
      await missions.current({ sessionId: 'session-1', event: 'recall' }),
    ).toBeUndefined();
    expect(await readFile(config.logPath, 'utf8')).toContain('recall');
  });
});
