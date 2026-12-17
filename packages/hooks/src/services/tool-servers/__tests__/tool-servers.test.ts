import { execFileSync } from 'node:child_process';
import { mkdtempSync, utimesSync } from 'node:fs';
import { readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir, uptime } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HooksConfig } from '#src/config/hooks-config.js';
import type { ToolServerRecord } from '#src/services/tool-servers/tool-server-record.js';
import { FileToolServers } from '#src/services/tool-servers/tool-servers.js';

const claudePid = 4242;

let directory: string;
let config: HooksConfig;
let toolServers: FileToolServers;

class Records {
  static file(pid: number = claudePid): string {
    return path.join(config.toolServersDirectory, `${pid}.json`);
  }

  static async write(
    record: ToolServerRecord,
    pid: number = claudePid,
  ): Promise<void> {
    toolServers.register(claudePid);
    await writeFile(Records.file(pid), JSON.stringify(record));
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
  directory = mkdtempSync(path.join(tmpdir(), 'dash-tool-servers-'));
  config = new HooksConfig({
    stateDirectory: directory,
    mailboxRoot: path.join(directory, 'mailbox'),
  });
  toolServers = new FileToolServers({ config });
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('FileToolServers registering this process', () => {
  it('writes an owner-only record naming the Claude Code process, this process and when it started', async () => {
    toolServers.register(claudePid);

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

    toolServers.register(claudePid);

    expect(await readdir(config.toolServersDirectory)).toEqual([
      `${claudePid}.json`,
    ]);
    expect(JSON.parse(await readFile(Records.file(), 'utf8')).serverPid).toBe(
      process.pid,
    );
  });

  it('throws when the directory can’t be written, leaving no record', async () => {
    await writeFile(config.toolServersDirectory, 'a file, not a folder');

    expect(() => {
      toolServers.register(claudePid);
    }).toThrow();
  });
});

describe('FileToolServers.isRunning', () => {
  it('is true while the record names a live server of that Claude Code process', () => {
    toolServers.register(claudePid);

    expect(toolServers.isRunning(claudePid)).toBe(true);
  });

  it('is false with no Claude Code process, and with no record', () => {
    toolServers.register(claudePid);

    expect(toolServers.isRunning(undefined)).toBe(false);
    expect(toolServers.isRunning(claudePid + 1)).toBe(false);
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
    toolServers.register(claudePid);
    await writeFile(Records.file(), text);

    expect(toolServers.isRunning(claudePid)).toBe(false);
  });

  it('is false for a record that names another Claude Code process', async () => {
    await Records.write(Records.current({ claudePid: claudePid + 1 }));

    expect(toolServers.isRunning(claudePid)).toBe(false);
  });

  it('is false once the server process has exited', async () => {
    await Records.write(
      Records.current({ serverPid: Records.deadProcessId() }),
    );

    expect(toolServers.isRunning(claudePid)).toBe(false);
  });

  it('is false for a record file written before this boot', () => {
    toolServers.register(claudePid);
    Records.markOlderThanBoot();

    expect(toolServers.isRunning(claudePid)).toBe(false);
  });

  it('is false for a record that says the server started before this boot', async () => {
    const beforeBoot = new Date(Date.now() - uptime() * 1000 - 60_000);
    await Records.write(
      Records.current({ startedAt: beforeBoot.toISOString() }),
    );

    expect(toolServers.isRunning(claudePid)).toBe(false);
  });
});

describe('FileToolServers unregistering this process', () => {
  it('removes the record of this process', async () => {
    toolServers.register(claudePid);

    toolServers.unregister(claudePid);

    expect(await readdir(config.toolServersDirectory)).toEqual([]);
    expect(toolServers.isRunning(claudePid)).toBe(false);
  });

  it('keeps a record that names a newer server for the same Claude Code process', async () => {
    await Records.write(Records.current({ serverPid: process.ppid }));

    toolServers.unregister(claudePid);

    expect(await readdir(config.toolServersDirectory)).toEqual([
      `${claudePid}.json`,
    ]);
    expect(toolServers.isRunning(claudePid)).toBe(true);
  });

  it('keeps a damaged record, and does nothing when there is none', async () => {
    toolServers.unregister(claudePid);
    toolServers.register(claudePid);
    await writeFile(Records.file(), 'oops');

    toolServers.unregister(claudePid);

    expect(await readFile(Records.file(), 'utf8')).toBe('oops');
  });
});
