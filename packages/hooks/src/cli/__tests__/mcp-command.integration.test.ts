import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';
import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import { FileToolServers } from '#src/services/tool-servers/tool-servers.js';

const recordSchema = z.object({ claudePid: z.number(), serverPid: z.number() });

let scratch: ToolServerScratch;
let toolServers: FileToolServers;

class Record {
  /** The servers here are children of the test process, so it is the Claude Code process they name. */
  static readonly CLAUDE_PID = process.pid;

  static directory(): string {
    return scratch.state.config.toolServersDirectory;
  }

  static async read(): Promise<z.output<typeof recordSchema>> {
    return recordSchema.parse(
      JSON.parse(
        await readFile(
          path.join(Record.directory(), `${Record.CLAUDE_PID}.json`),
          'utf8',
        ),
      ),
    );
  }

  static async files(): Promise<string[]> {
    return readdir(Record.directory()).catch(() => []);
  }
}

beforeEach(() => {
  scratch = new ToolServerScratch();
  toolServers = new FileToolServers({ config: scratch.state.config });
});

afterEach(async () => {
  await scratch.remove();
});

describe('dash-hooks mcp recording that it is running', () => {
  it('names the Claude Code process and itself while it serves, with an owner-only file', async () => {
    const server = scratch.startServer();
    await server.initialize();

    expect(await Record.read()).toEqual({
      claudePid: Record.CLAUDE_PID,
      serverPid: server.pid,
    });
    expect(toolServers.isRunning(Record.CLAUDE_PID)).toBe(true);
    expect(
      (await stat(path.join(Record.directory(), `${Record.CLAUDE_PID}.json`)))
        .mode & 0o777,
    ).toBe(0o600);
    expect(await Record.files()).toEqual([`${Record.CLAUDE_PID}.json`]);
  });

  it('removes the record when its input is closed, and exits 0', async () => {
    const server = scratch.startServer();
    await server.initialize();

    expect(await server.stop()).toBe(0);

    expect(await Record.files()).toEqual([]);
    expect(toolServers.isRunning(Record.CLAUDE_PID)).toBe(false);
  });

  it.each([
    ['SIGTERM', 143],
    ['SIGINT', 130],
    ['SIGHUP', 129],
  ] as const)('removes the record on %s and exits %i', async (signal, code) => {
    const server = scratch.startServer();
    await server.initialize();

    expect(await server.endWith(signal)).toBe(code);

    expect(await Record.files()).toEqual([]);
  });

  it('leaves the record when killed outright, which reads as not running', async () => {
    const server = scratch.startServer();
    await server.initialize();

    expect(await server.endWith('SIGKILL')).toBeNull();

    expect(await Record.files()).toEqual([`${Record.CLAUDE_PID}.json`]);
    expect(toolServers.isRunning(Record.CLAUDE_PID)).toBe(false);
  });

  it('keeps a newer server’s record when the server it replaced stops', async () => {
    const replaced = scratch.startServer();
    await replaced.initialize();
    const newer = scratch.startServer();
    await newer.initialize();
    await RealWait.until(
      async () => (await Record.read()).serverPid === newer.pid,
      'the newer server to record itself',
      5_000,
    );

    await replaced.stop();

    expect((await Record.read()).serverPid).toBe(newer.pid);
    expect(toolServers.isRunning(Record.CLAUDE_PID)).toBe(true);
    await newer.stop();
    expect(await Record.files()).toEqual([]);
  });
});

describe('dash-hooks mcp that cannot write its record', () => {
  it('keeps serving, and logs why', async () => {
    await writeFile(Record.directory(), 'a file, not a folder');
    const server = scratch.startServer();

    expect((await server.initialize()).serverInfo.name).toBe('dash');
    expect(await server.stop()).toBe(0);
    expect(await scratch.state.log()).toMatch(/mcp-record pid=\d+ /);
  });
});
