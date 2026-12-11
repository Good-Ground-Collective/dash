import { readFile, stat, writeFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AwayCommand } from '#src/cli/away-command.js';
import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { HookProcess } from '#src/__tests__/support/hook-process/hook-process.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';

let state: ScratchState;
let ingest: FakeIngest;

beforeEach(async () => {
  state = new ScratchState();
  ingest = await FakeIngest.start();
});

afterEach(async () => {
  await ingest.stop();
  await state.remove();
});

/** Runs the real `dash-hooks away` process against the fake Mission Control. */
class AwayRun {
  static run(args: string[], url: string | null = ingest.url) {
    return HookProcess.run({
      stateDirectory: state.directory,
      command: 'away',
      stdin: '',
      args: ['away', ...args],
      env: url === null ? {} : HookProcess.relayEnv(url),
    });
  }

  static async cache(): Promise<{
    away: boolean;
    updatedAt: string | null;
    fetchedAt: string;
  }> {
    return JSON.parse(await readFile(state.config.awayCachePath, 'utf8'));
  }

  static async everythingPrinted(run: {
    stdout: string;
    stderr: string;
  }): Promise<string> {
    return `${run.stdout}${run.stderr}${await state.log()}${await state.relayLog()}`;
  }
}

describe('dash-hooks away when Mission Control has moved', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('sets presence under the new address when the old origin is configured and the probe succeeds', async () => {
    const requested: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        requested.push(url);
        return Promise.resolve(
          url.endsWith('/healthz')
            ? Response.json({ status: 'ok', checks: {} })
            : Response.json({ away: true, updatedAt: null }),
        );
      }),
    );
    vi.stubEnv('DASH_STATE_DIR', state.directory);
    vi.stubEnv('XDG_CONFIG_HOME', state.directory);
    vi.stubEnv('DASH_API_URL', 'https://api.dash.doublel.studio/');
    vi.stubEnv('DASH_API_KEY', FakeIngest.API_KEY);
    vi.stubEnv('DASH_REPORTER_NAME', FakeIngest.REPORTER);
    const stdout = vi
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true);

    await AwayCommand.main(['away', 'on']);

    expect(requested).toEqual([
      'https://dash.doublel.studio/mc/healthz',
      `https://dash.doublel.studio/mc/api/agents/${FakeIngest.REPORTER}/presence`,
    ]);
    expect(stdout).toHaveBeenCalledWith("I'm away: on\n");
  });
});

describe('dash-hooks away', () => {
  it("prints Mission Control's current state and refreshes the cache", async () => {
    ingest.setAway(true);

    const run = await AwayRun.run([]);

    expect(run.code).toBe(0);
    expect(run.stdout).toBe(
      "I'm away: on (changed 2026-12-04T10:00:00.000Z)\n",
    );
    expect(await AwayRun.cache()).toMatchObject({
      away: true,
      updatedAt: '2026-12-04T10:00:00.000Z',
    });
    expect(ingest.presenceRoute.puts).toEqual([]);
  });

  it('prints the cached state and its age when Mission Control is unreachable', async () => {
    await ingest.stop();
    await writeFile(
      state.config.awayCachePath,
      JSON.stringify({
        away: true,
        updatedAt: '2026-12-04T10:00:00.000Z',
        fetchedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
      }),
    );

    const run = await AwayRun.run([]);

    expect(run.code).toBe(0);
    expect(run.stdout).toBe(
      "I'm away: on (changed 2026-12-04T10:00:00.000Z) (from the cache, 5m old; Mission Control is unreachable)\n",
    );
    expect(await AwayRun.everythingPrinted(run)).not.toContain(
      FakeIngest.API_KEY,
    );
  });

  it('exits non-zero when Mission Control is unreachable and nothing is cached', async () => {
    await ingest.stop();

    const run = await AwayRun.run([]);

    expect(run.code).toBe(1);
    expect(run.stdout).toBe('');
    expect(run.stderr.trimEnd().split('\n')).toHaveLength(1);
    expect(await AwayRun.everythingPrinted(run)).not.toContain(
      FakeIngest.API_KEY,
    );
  });
});

describe('dash-hooks away on|off', () => {
  it.each([
    { word: 'on', away: true },
    { word: 'off', away: false },
  ])(
    'sets the flag with a PUT, writes the cache, then prints the new state for $word',
    async ({ word, away }) => {
      ingest.setAway(!away);

      const run = await AwayRun.run([word]);

      expect(run.code).toBe(0);
      expect(run.stdout).toBe(
        "I'm away: " + `${word} (changed 2026-12-04T10:00:00.000Z)\n`,
      );
      expect(ingest.presenceRoute.puts.map((body) => JSON.parse(body))).toEqual(
        [{ away }],
      );
      expect(await AwayRun.cache()).toMatchObject({ away });
      expect((await stat(state.config.awayCachePath)).mode & 0o777).toBe(0o600);
    },
  );
});

describe('dash-hooks away failures', () => {
  it.each([
    { command: 'away', args: [] },
    { command: 'away on', args: ['on'] },
  ])(
    'prints a one-line error, exits non-zero and leaves the cache alone when the key is refused for $command',
    async ({ args }) => {
      ingest.mode = 'refuse';

      const run = await AwayRun.run(args);

      expect(run.code).toBe(1);
      expect(run.stdout).toBe('');
      expect(run.stderr.trimEnd().split('\n')).toHaveLength(1);
      expect(run.stderr).toContain('401');
      expect(await AwayRun.everythingPrinted(run)).not.toContain(
        FakeIngest.API_KEY,
      );
      await expect(stat(state.config.awayCachePath)).rejects.toMatchObject({
        code: 'ENOENT',
      });
    },
  );

  it('does not write the cache when setting fails because Mission Control is unreachable', async () => {
    await ingest.stop();

    const run = await AwayRun.run(['on']);

    expect(run.code).toBe(1);
    expect(run.stderr.trimEnd().split('\n')).toHaveLength(1);
    await expect(stat(state.config.awayCachePath)).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('prints a one-line error and exits non-zero when nothing configures it', async () => {
    const run = await AwayRun.run(['on'], null);

    expect(run.code).toBe(1);
    expect(run.stdout).toBe('');
    expect(run.stderr.trimEnd().split('\n')).toHaveLength(1);
    expect(run.stderr).toContain('hooks.json');
  });

  it('exits 3 with the usage on arguments it does not know', async () => {
    const run = await AwayRun.run(['maybe']);

    expect(run.code).toBe(3);
    expect(run.stderr).toBe('Usage: dash-hooks away [on|off]\n');
    expect(ingest.presenceRoute.requests).toEqual([]);
  });
});

describe('dash-hooks away presence failures', () => {
  it.each([
    { word: 'on', detail: 'it could not be reached' },
    { word: 'off', detail: 'it could not be reached' },
    { word: 'on', detail: 'it answered HTTP 500' },
    { word: 'off', detail: 'it answered HTTP 500' },
  ])(
    'names a presence failure without heartbeat wording for away $word when $detail',
    async ({ word, detail }) => {
      if (detail.endsWith('500')) {
        ingest.presenceRoute.status = 500;
      } else {
        await ingest.stop();
      }

      const run = await AwayRun.run([word]);

      expect(run.code).not.toBe(0);
      expect(run.stdout).toBe('');
      expect(run.stderr.trimEnd().split('\n')).toHaveLength(1);
      expect(run.stderr.startsWith('dash-hooks away:')).toBe(true);
      expect(run.stderr).not.toMatch(/heartbeat/i);
      if (detail.endsWith('500')) {
        expect(run.stderr).toContain(detail);
      }
      expect(await AwayRun.everythingPrinted(run)).not.toContain(
        FakeIngest.API_KEY,
      );
    },
  );
});
