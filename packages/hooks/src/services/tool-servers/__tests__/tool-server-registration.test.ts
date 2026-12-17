import { mkdtempSync } from 'node:fs';
import { chmod, readFile, rm, writeFile } from 'node:fs/promises';
import { constants, tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HooksConfig } from '#src/config/hooks-config.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { ToolServerRegistration } from '#src/services/tool-servers/tool-server-registration.js';
import { FileToolServers } from '#src/services/tool-servers/tool-servers.js';

const claudePid = 4242;

let directory: string;
let config: HooksConfig;
let toolServers: FileToolServers;
let registration: ToolServerRegistration;
let listeners: Map<string, () => void>;
let exit: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'dash-tool-server-reg-'));
  config = new HooksConfig({
    stateDirectory: directory,
    mailboxRoot: path.join(directory, 'mailbox'),
  });
  toolServers = new FileToolServers({ config });
  registration = new ToolServerRegistration({
    toolServers,
    claudePid,
    log: new FileHookLog({ logPath: config.logPath }),
  });
  listeners = new Map();
  vi.spyOn(process, 'once').mockImplementation((event, listener) => {
    listeners.set(String(event), () => {
      listener();
    });
    return process;
  });
  // SAFETY: the real `process.exit` never returns, and the test only needs the call recorded.
  exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await chmod(config.toolServersDirectory, 0o700).catch(() => undefined);
  await rm(directory, { recursive: true, force: true });
});

describe('ToolServerRegistration starting', () => {
  it('records this process as the server of the Claude Code process', async () => {
    registration.start();

    expect(
      JSON.parse(
        await readFile(
          path.join(config.toolServersDirectory, `${claudePid}.json`),
          'utf8',
        ),
      ),
    ).toMatchObject({ claudePid, serverPid: process.pid });
    expect(toolServers.isRunning(claudePid)).toBe(true);
  });

  it('removes the record when the process exits', () => {
    registration.start();

    listeners.get('exit')?.();

    expect(toolServers.isRunning(claudePid)).toBe(false);
  });

  it('leaves a newer server’s record when the process exits', async () => {
    registration.start();
    await writeFile(
      path.join(config.toolServersDirectory, `${claudePid}.json`),
      JSON.stringify({
        claudePid,
        serverPid: process.ppid,
        startedAt: new Date().toISOString(),
      }),
    );

    listeners.get('exit')?.();

    expect(toolServers.isRunning(claudePid)).toBe(true);
  });

  it.each(['SIGTERM', 'SIGINT', 'SIGHUP'] as const)(
    'ends the process on %s with the code a shell reports for it',
    (signal) => {
      registration.start();

      listeners.get(signal)?.();

      expect(exit).toHaveBeenCalledExactlyOnceWith(
        128 + constants.signals[signal],
      );
    },
  );
});

describe('ToolServerRegistration when the record can’t be written', () => {
  it('logs why, throws nothing and arranges nothing', async () => {
    await writeFile(config.toolServersDirectory, 'a file, not a folder');

    expect(() => {
      registration.start();
    }).not.toThrow();

    expect(listeners.size).toBe(0);
    expect(await readFile(config.logPath, 'utf8')).toMatch(
      /mcp-record pid=\d+ /,
    );
  });
});

describe('ToolServerRegistration when the record can’t be removed', () => {
  it.skipIf(process.getuid?.() === 0)(
    'logs why and throws nothing',
    async () => {
      registration.start();
      await chmod(config.toolServersDirectory, 0o500);

      expect(() => listeners.get('exit')?.()).not.toThrow();

      expect(await readFile(config.logPath, 'utf8')).toMatch(
        /mcp-record pid=\d+ /,
      );
    },
  );
});
