import { execFileSync } from 'node:child_process';
import { mkdtempSync, utimesSync } from 'node:fs';
import { readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir, uptime } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HooksConfig } from '#src/config/hooks-config.js';
import type { ToolServerRecord } from '#src/services/tool-server-registry/tool-server-record.js';
import { FileToolServerRegistry } from '#src/services/tool-server-registry/tool-server-registry.js';

const claudePid = 4242;

let directory: string;
let config: HooksConfig;
let registry: FileToolServerRegistry;

class Records {
  static file(): string {
    return path.join(config.toolServersDirectory, `${claudePid}.json`);
  }

  static async write(record: ToolServerRecord): Promise<void> {
    registry.register(claudePid);
    await writeFile(Records.file(), JSON.stringify(record));
  }

  static current(overrides: Partial<ToolServerRecord> = {}): ToolServerRecord {
    return {
      claudePid,
      serverPid: process.pid,
      startedAt: new Date().toISOString(),
      ...overrides,
    };
  }

  static markOlderThanBoot(): void {
    const beforeBoot = (Date.now() - uptime() * 1000 - 60_000) / 1000;
    utimesSync(Records.file(), beforeBoot, beforeBoot);
  }

  static deadProcessId(): number {
    return Number(
      execFileSync(process.execPath, [
        '-e',
        'process.stdout.write(String(process.pid))',
      ]),
    );
  }
}

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'dash-tool-server-registry-'));
  config = new HooksConfig({
    stateDirectory: directory,
    mailboxRoot: path.join(directory, 'mailbox'),
  });
  registry = new FileToolServerRegistry({ config });
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('FileToolServerRegistry registering this process', () => {
  it('writes an owner-only record naming the Claude Code process, this process and when it started', async () => {
    registry.register(claudePid);

    const record = JSON.parse(await readFile(Records.file(), 'utf8'));
    expect(record).toEqual({
      claudePid,
      serverPid: process.pid,
      startedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
    });
    expect(Date.now() - Date.parse(record.startedAt)).toBeGreaterThanOrEqual(0);
    expect((await stat(Records.file())).mode & 0o777).toBe(0o600);
  });

  it('leaves no temporary file behind, and replaces an earlier server’s record', async () => {
    await Records.write(Records.current({ serverPid: 1 }));

    registry.register(claudePid);

    expect(await readdir(config.toolServersDirectory)).toEqual([
      `${claudePid}.json`,
    ]);
    expect(JSON.parse(await readFile(Records.file(), 'utf8')).serverPid).toBe(
      process.pid,
    );
  });

  it('throws when the directory can’t be written', async () => {
    await writeFile(config.toolServersDirectory, 'a file, not a folder');

    expect(() => {
      registry.register(claudePid);
    }).toThrow();
  });
});

describe('FileToolServerRegistry.isRunning', () => {
  it('is true while the record names a live server of that Claude Code process', () => {
    registry.register(claudePid);

    expect(registry.isRunning(claudePid)).toBe(true);
  });

  it('is false with no Claude Code process', () => {
    registry.register(claudePid);

    expect(registry.isRunning(undefined)).toBe(false);
  });

  it('is false with no record for that Claude Code process', () => {
    registry.register(claudePid);

    expect(registry.isRunning(claudePid + 1)).toBe(false);
  });

  it.each([
    ['empty', ''],
    ['not JSON', 'oops'],
    ['missing fields', '{"claudePid":4242}'],
    [
      'a server process ID that is not a number',
      JSON.stringify({
        claudePid,
        serverPid: 'x',
        startedAt: new Date().toISOString(),
      }),
    ],
  ])('is false for a record that is %s', async (_case, text) => {
    registry.register(claudePid);
    await writeFile(Records.file(), text);

    expect(registry.isRunning(claudePid)).toBe(false);
  });

  it('is false for a record that names another Claude Code process', async () => {
    await Records.write(Records.current({ claudePid: claudePid + 1 }));

    expect(registry.isRunning(claudePid)).toBe(false);
  });

  it('is false once the server process has exited', async () => {
    await Records.write(
      Records.current({ serverPid: Records.deadProcessId() }),
    );

    expect(registry.isRunning(claudePid)).toBe(false);
  });

  it('is false for a record file written before this boot', () => {
    registry.register(claudePid);
    Records.markOlderThanBoot();

    expect(registry.isRunning(claudePid)).toBe(false);
  });

  it('is false for a record that says the server started before this boot', async () => {
    const beforeBoot = new Date(Date.now() - uptime() * 1000 - 60_000);
    await Records.write(
      Records.current({ startedAt: beforeBoot.toISOString() }),
    );

    expect(registry.isRunning(claudePid)).toBe(false);
  });
});

describe('FileToolServerRegistry unregistering this process', () => {
  it('removes the record of this process', async () => {
    registry.register(claudePid);

    registry.unregister(claudePid);

    expect(await readdir(config.toolServersDirectory)).toEqual([]);
    expect(registry.isRunning(claudePid)).toBe(false);
  });

  it('keeps a record that names a newer server for the same Claude Code process', async () => {
    await Records.write(Records.current({ serverPid: process.ppid }));

    registry.unregister(claudePid);

    expect(await readdir(config.toolServersDirectory)).toEqual([
      `${claudePid}.json`,
    ]);
    expect(registry.isRunning(claudePid)).toBe(true);
  });

  it('keeps a damaged record, and does nothing when there is none', async () => {
    registry.unregister(claudePid);
    registry.register(claudePid);
    await writeFile(Records.file(), 'oops');

    registry.unregister(claudePid);

    expect(await readFile(Records.file(), 'utf8')).toBe('oops');
  });
});
