import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';
import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import { FileToolServerRegistry } from '#src/services/tool-server-registry/tool-server-registry.js';

const recordSchema = z.object({ claudePid: z.number(), serverPid: z.number() });

let scratch: ToolServerScratch;
let registry: FileToolServerRegistry;

class RunningRecord {
  /** The servers here are children of the test process, so it is the Claude Code process they name. */
  static readonly CLAUDE_PID = process.pid;

  static directory(): string {
    return scratch.state.config.toolServersDirectory;
  }

  static async read(): Promise<z.output<typeof recordSchema>> {
    return recordSchema.parse(
      JSON.parse(
        await readFile(
          path.join(
            RunningRecord.directory(),
            `${RunningRecord.CLAUDE_PID}.json`,
          ),
          'utf8',
        ),
      ),
    );
  }

  static async files(): Promise<string[]> {
    return readdir(RunningRecord.directory()).catch(() => []);
  }
}

beforeEach(() => {
  scratch = new ToolServerScratch();
  registry = new FileToolServerRegistry({ config: scratch.state.config });
});

afterEach(async () => {
  await scratch.remove();
});

describe('dash-hooks mcp recording that it is running', () => {
  it('names the Claude Code process and itself while it serves, with an owner-only file', async () => {
    const server = scratch.startServer();
    await server.initialize();

    expect(await RunningRecord.read()).toEqual({
      claudePid: RunningRecord.CLAUDE_PID,
      serverPid: server.pid,
    });
    expect(registry.isRunning(RunningRecord.CLAUDE_PID)).toBe(true);
    expect(
      (
        await stat(
          path.join(
            RunningRecord.directory(),
            `${RunningRecord.CLAUDE_PID}.json`,
          ),
        )
      ).mode & 0o777,
    ).toBe(0o600);
    expect(await RunningRecord.files()).toEqual([
      `${RunningRecord.CLAUDE_PID}.json`,
    ]);
  });
});

describe('dash-hooks mcp removing its record when it stops', () => {
  it('removes the record when its input is closed, and exits 0', async () => {
    const server = scratch.startServer();
    await server.initialize();

    expect(await server.stop()).toBe(0);

    expect(await RunningRecord.files()).toEqual([]);
    expect(registry.isRunning(RunningRecord.CLAUDE_PID)).toBe(false);
  });

  it.each([
    ['SIGTERM', 143],
    ['SIGINT', 130],
    ['SIGHUP', 129],
  ] as const)('removes the record on %s and exits %i', async (signal, code) => {
    const server = scratch.startServer();
    await server.initialize();

    expect(await server.endWith(signal)).toBe(code);

    expect(await RunningRecord.files()).toEqual([]);
  });

  it('leaves the record when killed outright, which reads as not running once its process is gone', async () => {
    const server = scratch.startServer();
    await server.initialize();

    expect(await server.endWith('SIGKILL')).toBeNull();

    expect(await RunningRecord.files()).toEqual([
      `${RunningRecord.CLAUDE_PID}.json`,
    ]);
    expect(registry.isRunning(RunningRecord.CLAUDE_PID)).toBe(false);
  });
});

describe('dash-hooks mcp replaced by a newer server', () => {
  it('keeps a newer server’s record when the server it replaced stops', async () => {
    const replaced = scratch.startServer();
    await replaced.initialize();
    const newer = scratch.startServer();
    await newer.initialize();
    await RealWait.until(
      async () => (await RunningRecord.read()).serverPid === newer.pid,
      'the newer server to record itself',
      5_000,
    );

    await replaced.stop();

    expect((await RunningRecord.read()).serverPid).toBe(newer.pid);
    expect(registry.isRunning(RunningRecord.CLAUDE_PID)).toBe(true);
    await newer.stop();
    expect(await RunningRecord.files()).toEqual([]);
  });
});

describe('dash-hooks mcp that cannot write its record', () => {
  it('keeps serving, and logs why', async () => {
    await writeFile(RunningRecord.directory(), 'a file, not a folder');
    const server = scratch.startServer();

    expect((await server.initialize()).serverInfo.name).toBe('dash');
    expect(await server.stop()).toBe(0);
    expect(await scratch.state.log()).toMatch(/mcp-record pid=\d+ /);
  });

  it('still exits 143 on SIGTERM', async () => {
    await writeFile(RunningRecord.directory(), 'a file, not a folder');
    const server = scratch.startServer();
    await server.initialize();

    expect(await server.endWith('SIGTERM')).toBe(143);
  });
});
