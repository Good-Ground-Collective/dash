import { mkdtempSync } from 'node:fs';
import { readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HooksConfig } from '#src/config/hooks-config.js';
import type { MissionScopeRecord } from '#src/services/mission-scope/mission-scope-record.js';
import { FileMissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';

const scope: MissionScopeRecord = {
  sessionId: 'session-1',
  harness: 'claude-code',
  kind: 'epic',
  id: '662',
  cwd: '/work/dash',
  repository: 'Good-Ground-Collective/dash',
  startedAt: '2026-12-05T10:00:00.000Z',
};

let directory: string;
let config: HooksConfig;
let store: FileMissionScopeStore;

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'mission-scope-store-'));
  config = new HooksConfig({
    stateDirectory: directory,
    mailboxRoot: path.join(directory, 'mailbox'),
  });
  store = new FileMissionScopeStore({ config });
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('FileMissionScopeStore', () => {
  it('lists what it recorded, replacing a session’s earlier record', async () => {
    await store.record(scope);
    await store.record({ ...scope, sessionId: 'session-2', id: '9' });
    await store.record({ ...scope, kind: 'initiative', id: '4' });

    const listed = await store.list();

    expect(listed).toHaveLength(2);
    expect(listed).toContainEqual({ ...scope, kind: 'initiative', id: '4' });
    expect(listed).toContainEqual({
      ...scope,
      sessionId: 'session-2',
      id: '9',
    });
  });

  it('writes an owner-only file and leaves no temporary file behind', async () => {
    await store.record(scope);

    const file = path.join(config.missionsDirectory, 'session-1.json');
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(await readdir(config.missionsDirectory)).toEqual(['session-1.json']);
  });

  it('omits an unknown repository from the file', async () => {
    const { repository: _unknown, ...withoutRepository } = scope;
    await store.record(withoutRepository);

    expect(await store.list()).toEqual([withoutRepository]);
  });

  it('forgets a cleared session and tolerates clearing one it never had', async () => {
    await store.record(scope);

    await store.clear('session-1');
    await store.clear('session-never');

    expect(await store.list()).toEqual([]);
  });

  it('lists nothing before any record exists and skips damaged files', async () => {
    expect(await store.list()).toEqual([]);

    await store.record(scope);
    await writeFile(path.join(config.missionsDirectory, 'broken.json'), '{');
    await writeFile(
      path.join(config.missionsDirectory, '.session-1.json.1.tmp'),
      '{}',
    );

    expect(await store.list()).toEqual([scope]);
  });
});

describe('FileMissionScopeStore lookup', () => {
  it('finds a recorded session', async () => {
    await store.record(scope);

    expect(await store.lookup('session-1')).toEqual({
      outcome: 'found',
      scope,
    });
  });

  it('says absent for a session it never recorded', async () => {
    expect(await store.lookup('session-never')).toEqual({
      outcome: 'absent',
    });
  });

  it('says unreadable for a file that is not JSON', async () => {
    await store.record(scope);
    await writeFile(
      path.join(config.missionsDirectory, 'session-1.json'),
      'oops',
    );

    expect((await store.lookup('session-1')).outcome).toBe('unreadable');
  });

  it('says unreadable when the file names another session', async () => {
    await store.record(scope);
    await writeFile(
      path.join(config.missionsDirectory, 'session-1.json'),
      JSON.stringify({ ...scope, sessionId: 'someone-else' }),
    );

    expect((await store.lookup('session-1')).outcome).toBe('unreadable');
  });
});
