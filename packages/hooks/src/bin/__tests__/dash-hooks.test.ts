import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FakeCollector } from '#src/__tests__/support/fake-collector.js';
import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { RecordedPayloads } from '#src/__tests__/support/recorded-payloads.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';

interface HookRun {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Runs the real `dash-hooks` entry point from source, as Claude Code would, in its own process. */
class HookProcess {
  static readonly ENTRY = fileURLToPath(
    new URL('../dash-hooks.ts', import.meta.url),
  );

  static readonly ARGS = [
    '--conditions=@good-ground-collective/dash-hooks-source',
    HookProcess.ENTRY,
  ];

  /** Only the scratch directory, so no test reads the real `~/.config/dash/hooks.json` or sends to a real Mission Control. */
  static env(stateDirectory: string, extra: Record<string, string> = {}) {
    return {
      DASH_STATE_DIR: stateDirectory,
      HOME: stateDirectory,
      XDG_CONFIG_HOME: stateDirectory,
      ...extra,
    };
  }

  /** The relay environment for the fake ingest, with a short idle period. */
  static relayEnv(url: string) {
    return {
      DASH_API_URL: url,
      DASH_API_KEY: FakeIngest.API_KEY,
      DASH_REPORTER_NAME: FakeIngest.REPORTER,
      DASH_RELAY_IDLE_MS: '100',
    };
  }

  static run(props: {
    stateDirectory: string;
    command: string;
    stdin: string;
    env?: Record<string, string>;
    args?: string[];
  }): Promise<HookRun> {
    return new Promise((resolve) => {
      const child = execFile(
        process.execPath,
        [...HookProcess.ARGS, ...(props.args ?? [props.command])],
        { env: HookProcess.env(props.stateDirectory, props.env) },
        (_error, stdout, stderr) => {
          resolve({ code: child.exitCode, stdout, stderr });
        },
      );
      child.stdin?.end(props.stdin);
    });
  }
}

let state: ScratchState;

beforeEach(() => {
  state = new ScratchState();
});

afterEach(async () => {
  await state.remove();
});

describe('dash-hooks', () => {
  it('gives hooks that fire at once in one session distinct, increasing seq values', async () => {
    const payload = RecordedPayloads.for('subagent-start', {
      cwd: state.directory,
      transcriptPath: 'unused',
    });
    const runs = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        HookProcess.run({
          stateDirectory: state.directory,
          command: 'subagent-start',
          stdin: JSON.stringify({ ...payload, agent_id: `agent-${index}` }),
        }),
      ),
    );

    expect(runs.every((run) => run.code === 0 && run.stdout === '')).toBe(true);
    const seqs = (await state.heartbeats(RecordedPayloads.SESSION_ID)).map(
      ({ payload: heartbeat }) => heartbeat.seq,
    );
    expect(seqs).toEqual(Array.from({ length: 20 }, (_, index) => index));
  }, 30_000);

  it('exits 0 and logs when writing the outbox fails', async () => {
    await writeFile(
      state.config.outboxDirectory,
      'a file where the outbox folder should be',
    );

    const run = await HookProcess.run({
      stateDirectory: state.directory,
      command: 'stop',
      stdin: JSON.stringify(
        RecordedPayloads.for('stop', {
          cwd: state.directory,
          transcriptPath: 'unused',
        }),
      ),
    });

    expect(run).toEqual({ code: 0, stdout: '', stderr: '' });
    expect(await state.log()).toMatch(/ stop pid=\d+ Error: EEXIST/);
  });

  it('exits 0 and logs when the hook input is not JSON', async () => {
    const run = await HookProcess.run({
      stateDirectory: state.directory,
      command: 'user-prompt-submit',
      stdin: 'not json',
    });

    expect(run.code).toBe(0);
    expect(await state.log()).toContain('user-prompt-submit');
  });

  it('logs an unknown harness against the event positional', async () => {
    await HookProcess.run({
      stateDirectory: state.directory,
      command: 'stop',
      args: ['--harness', 'vim', 'stop'],
      stdin: '',
    });

    expect(await state.log()).toContain(' stop pid=');
    expect(await state.log()).not.toContain('--harness pid=');
  });
});

describe('dash-hooks relay', () => {
  it('starts from a hook, delivers the heartbeat and exits once the outbox is drained', async () => {
    const ingest = await FakeIngest.start();
    try {
      await HookProcess.run({
        stateDirectory: state.directory,
        command: 'stop',
        stdin: JSON.stringify(
          RecordedPayloads.for('stop', {
            cwd: state.directory,
            transcriptPath: 'unused',
          }),
        ),
        env: HookProcess.relayEnv(ingest.url),
      });

      let relayRunning = true;
      for (let waited = 0; waited < 10_000 && relayRunning; waited += 50) {
        await sleep(50);
        relayRunning = await stat(state.config.relayPidPath).then(
          () => true,
          () => ingest.stored.length === 0,
        );
      }

      expect(relayRunning).toBe(false);
      expect(ingest.seqs()).toEqual([0]);
      expect(await state.relayLog()).toBe('');
    } finally {
      await ingest.stop();
    }
  }, 15_000);

  it('loses nothing and stores nothing twice when the relay is killed mid-send', async () => {
    const ingest = await FakeIngest.start();
    try {
      await state.writeTurns(3);
      ingest.mode = 'store-then-hang';
      const env = HookProcess.env(
        state.directory,
        HookProcess.relayEnv(ingest.url),
      );

      const killed = spawn(process.execPath, [...HookProcess.ARGS, 'relay'], {
        env,
      });
      await ingest.untilHung();
      killed.kill('SIGKILL');
      await once(killed, 'exit');

      ingest.mode = 'up';
      const resumed = spawn(process.execPath, [...HookProcess.ARGS, 'relay'], {
        env,
      });
      const [code] = await once(resumed, 'exit');

      expect(code).toBe(0);
      expect(ingest.sent).toBe(12);
      expect(ingest.seqs()).toEqual([0, 1, 2, 3, 4, 5]);
    } finally {
      await ingest.stop();
    }
  }, 15_000);
});

/** A hooks.json with a tee section, a fake Dash and a fake extra upstream, and what it takes to find the detached tee afterwards. */
class TeeSetup {
  readonly metrics = Buffer.from([0x0a, 0x00, 0xff, 0x01]);
  readonly dash: FakeCollector;
  readonly other: FakeCollector;
  readonly port: number;

  private constructor(props: {
    dash: FakeCollector;
    other: FakeCollector;
    port: number;
  }) {
    this.dash = props.dash;
    this.other = props.other;
    this.port = props.port;
  }

  env() {
    return {
      DASH_API_URL: this.dash.url,
      DASH_API_KEY: FakeIngest.API_KEY,
      DASH_REPORTER_NAME: FakeIngest.REPORTER,
    };
  }

  /** Exports until the tee a hook started is listening, and returns its answer. */
  async exportWhenListening(): Promise<Response | undefined> {
    for (let waited = 0; waited < 10_000; waited += 100) {
      await sleep(100);
      const answer = await fetch(`http://127.0.0.1:${this.port}/v1/metrics`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-protobuf' },
        body: new Uint8Array(this.metrics),
      }).catch(() => undefined);
      if (answer !== undefined) {
        return answer;
      }
    }
    return undefined;
  }

  async untilDelivered(): Promise<void> {
    for (let waited = 0; waited < 5_000 && !this.delivered(); waited += 50) {
      await sleep(50);
    }
  }

  delivered(): boolean {
    return (
      this.other.requests.length > 0 &&
      this.dashBody()?.equals(this.metrics) === true
    );
  }

  dashBody(): Buffer | undefined {
    return this.dash.requests.find((request) =>
      request.path.endsWith('/otlp/v1/metrics'),
    )?.body;
  }

  async stop(teePidPath: string): Promise<void> {
    const pid = Number(await readFile(teePidPath, 'utf8').catch(() => 0));
    if (pid > 0) {
      process.kill(pid, 'SIGKILL');
    }
    await Promise.all([this.dash.stop(), this.other.stop()]);
  }

  static async create(directory: string): Promise<TeeSetup> {
    const dash = await FakeCollector.start();
    const other = await FakeCollector.start();
    const free = await FakeCollector.start();
    await free.stop();
    await mkdir(path.join(directory, 'dash'));
    await writeFile(
      path.join(directory, 'dash', 'hooks.json'),
      JSON.stringify({
        tee: {
          port: free.port,
          upstreams: [
            {
              url: `${other.url}/v1/metrics`,
              headers: { authorization: 'Bearer other-collector-token' },
            },
          ],
        },
      }),
      { mode: 0o600 },
    );
    return new TeeSetup({ dash, other, port: free.port });
  }
}

describe('dash-hooks tee', () => {
  it('starts from a hook and forwards Claude Code metrics to Dash and the other upstream', async () => {
    const setup = await TeeSetup.create(state.directory);
    try {
      await HookProcess.run({
        stateDirectory: state.directory,
        command: 'stop',
        stdin: JSON.stringify(
          RecordedPayloads.for('stop', {
            cwd: state.directory,
            transcriptPath: 'unused',
          }),
        ),
        env: setup.env(),
      });

      const answer = await setup.exportWhenListening();
      await setup.untilDelivered();

      expect(answer?.status).toBe(200);
      expect(setup.other.requests[0]?.body.equals(setup.metrics)).toBe(true);
      expect(setup.dashBody()?.equals(setup.metrics)).toBe(true);
    } finally {
      await setup.stop(state.config.teePidPath);
    }
  }, 20_000);
});
