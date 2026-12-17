import type { ChildProcess } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';

import { ReaderLeases } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AskScenario } from '#src/__tests__/support/ask-scenario/ask-scenario.js';
import { ModuleLoadRecorder } from '#src/__tests__/support/module-load-recorder/module-load-recorder.js';
import { RecordedPayloads } from '#src/__tests__/support/recorded-payloads.js';
import { RelayConfig } from '#src/config/relay-config.js';
import { DashHooksCommand } from '#src/cli/dash-hooks-command.js';
import { HookReaderLease } from '#src/services/reader-lease/hook-reader-lease.js';
import { MetricsTeeLauncher } from '#src/services/metrics-tee-launcher/metrics-tee-launcher.js';
import { RelayHaltRecord } from '#src/services/relay-halt-record/relay-halt-record.js';
import { RelayLauncher } from '#src/services/relay-launcher/relay-launcher.js';

let scenario: AskScenario;

beforeEach(async () => {
  scenario = new AskScenario();
  await scenario.setUp();
});

afterEach(async () => {
  await scenario.remove();
});

describe('dash-hooks pre-tool-use for AskUserQuestion', () => {
  it('prints nothing, writes only the heartbeat, and does not wait when the session is not routed', async () => {
    const result = await scenario.runProcess();

    expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
    expect(await scenario.state.heartbeats(AskScenario.SESSION)).toHaveLength(
      1,
    );
    const { questions } = await scenario.outbox();
    expect(questions).toEqual([]);
  });

  it('writes the heartbeat, then holds for Dash and prints the answer for a routed session', async () => {
    await scenario.setRole('orchestrator');

    const running = scenario.runProcess();
    const id = await scenario.waitForQuestionId();
    await scenario.answerWith(id, [
      { question: 'Pick a color', selected: ['Green'] },
      { question: 'Pick toppings', selected: ['Cheese', 'Olives'] },
    ]);
    const result = await running;

    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        permissionDecisionReason: 'Answered in Dash',
        updatedInput: {
          questions: AskScenario.RAW_QUESTIONS,
          answers: {
            'Pick a color': 'Green',
            'Pick toppings': 'Cheese, Olives',
          },
        },
      },
    });
    expect(await scenario.state.heartbeats(AskScenario.SESSION)).toHaveLength(
      1,
    );
  });

  it('holds for a worker while the owner is away, and lets the dialog appear when the owner returns', async () => {
    await scenario.setAway(true);

    const running = scenario.runProcess();
    await scenario.waitForQuestionId();
    await scenario.setAway(false);
    const result = await running;

    expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
    const { answers } = await scenario.outbox();
    expect(answers[0]?.payload).toMatchObject({
      outcome: 'withdrawn',
      reason: 'away-off',
    });
  });
});

describe('dash-hooks pre-tool-use for a signalled routed AskUserQuestion', () => {
  it('withdraws the question and exits 0 with no output when a routed hook is sent SIGTERM', async () => {
    await scenario.setRole('orchestrator');

    let child: ChildProcess | undefined;
    const running = scenario.runProcess((started) => {
      child = started;
    });
    await scenario.waitForQuestionId();
    child?.kill('SIGTERM');
    const result = await running;

    expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
    const { questions, answers } = await scenario.outbox();
    expect(answers).toHaveLength(1);
    expect(answers[0]?.payload).toEqual({
      questionId: questions[0]?.id,
      sessionId: AskScenario.SESSION,
      outcome: 'withdrawn',
      reason: 'agent',
      answeredIn: 'terminal',
      answers: [],
    });
  });
});

describe('dash-hooks hook path with the old Mission Control origin configured', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('starts the relay and the tee from the configured URL and makes no network request', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const configHome = scenario.state.directory;
    await mkdir(path.join(configHome, 'dash'));
    await writeFile(
      path.join(configHome, 'dash', 'hooks.json'),
      JSON.stringify({
        apiUrl: 'https://api.dash.doublel.studio',
        apiKey: 'dash_dev_secret-key-value',
        reporterName: 'seth-laptop',
        tee: {},
      }),
      { mode: 0o600 },
    );
    vi.stubEnv('XDG_CONFIG_HOME', configHome);
    const relay = vi
      .spyOn(RelayLauncher, 'startIfNeeded')
      .mockReturnValue('started');
    const tee = vi
      .spyOn(MetricsTeeLauncher, 'startIfNeeded')
      .mockReturnValue('started');

    await DashHooksCommand['startRelay']({
      config: scenario.state.config,
      relayConfig: await RelayConfig.load(),
    });
    await DashHooksCommand['startTee'](scenario.state.config);

    expect(relay.mock.calls[0]?.[0].relayConfig?.apiBase).toBe(
      'https://api.dash.doublel.studio',
    );
    expect(tee.mock.calls[0]?.[0].teeConfig?.dashMetricsUrl).toBe(
      'https://api.dash.doublel.studio/api/agents/otlp/v1/metrics',
    );
    expect(fetch).not.toHaveBeenCalled();
  });
});

/** The relay's configuration and the lease a hook event renews, in the scenario's scratch state. */
class HookLease {
  static readonly NOW = new Date('2026-12-07T10:00:00.000Z');

  static async configureRelay(): Promise<RelayConfig> {
    const configHome = scenario.state.directory;
    await mkdir(path.join(configHome, 'dash'));
    await writeFile(
      path.join(configHome, 'dash', 'hooks.json'),
      JSON.stringify({
        apiUrl: 'https://dash.example.com',
        apiKey: 'dash_dev_secret-key-value',
        reporterName: 'seth-laptop',
      }),
      { mode: 0o600 },
    );
    vi.stubEnv('XDG_CONFIG_HOME', configHome);

    const relayConfig = await RelayConfig.load();
    if (relayConfig === undefined) {
      throw new Error('the relay was not configured');
    }
    return relayConfig;
  }

  static async renew(): Promise<void> {
    await HookReaderLease.renew({
      config: scenario.state.config,
      relayConfig: await RelayConfig.load(),
    });
  }

  static fresh(afterMs = 0): boolean {
    return ReaderLeases.anyFresh(
      scenario.state.config.mailboxRoot,
      new Date(HookLease.NOW.getTime() + afterMs),
    );
  }
}

describe('dash-hooks reader lease on every hook event', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: HookLease.NOW });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('keeps a lease fresh for ten minutes when the relay is configured', async () => {
    await HookLease.configureRelay();

    await HookLease.renew();

    expect(HookLease.fresh(9 * 60_000)).toBe(true);
    expect(HookLease.fresh(10 * 60_000)).toBe(false);
  });

  it('writes no lease when no relay is configured', async () => {
    vi.stubEnv('XDG_CONFIG_HOME', scenario.state.directory);

    await HookLease.renew();

    expect(HookLease.fresh()).toBe(false);
  });

  it('writes no lease while the bench daemon is installed and the relay defers to it', async () => {
    await HookLease.configureRelay();
    await scenario.state.installBenchService();

    await HookLease.renew();

    expect(HookLease.fresh()).toBe(false);
  });

  it('writes no lease once Mission Control has refused the key', async () => {
    const relayConfig = await HookLease.configureRelay();
    await RelayHaltRecord.record({
      haltPath: scenario.state.config.relayHaltPath,
      fingerprint: relayConfig.fingerprint,
      status: 401,
      now: HookLease.NOW,
    });

    await HookLease.renew();

    expect(HookLease.fresh()).toBe(false);
  });
});

/**
 * A hook run in this process through `DashHooksCommand.main`, against the scenario's scratch state.
 * It clears the deadline timer `main` leaves pending on purpose, even when the hook fails, since it would exit the test run.
 */
class HookRun {
  /** A tool call the heartbeat mapper writes nothing for, so the lease is the only thing the hook leaves. */
  static async execute(): Promise<void> {
    vi.stubEnv('DASH_STATE_DIR', scenario.state.directory);
    vi.stubEnv('AGENTIC_STATE_DIR', scenario.state.config.mailboxRoot);
    // SAFETY: the hook only reads `isTTY` and the stream's text, which this readable provides.
    vi.spyOn(process, 'stdin', 'get').mockReturnValue(
      Object.assign(Readable.from([scenario.stdin({ toolName: 'Read' })]), {
        isTTY: false,
      }) as typeof process.stdin,
    );

    const timers = vi.spyOn(globalThis, 'setTimeout');
    try {
      await DashHooksCommand.main(['pre-tool-use']);
    } finally {
      timers.mock.calls.forEach(([, delay], index) => {
        const result = timers.mock.results[index];
        if (
          delay === DashHooksCommand.DEADLINE_MS &&
          result?.type === 'return'
        ) {
          clearTimeout(result.value);
        }
      });
      timers.mockRestore();
    }
  }
}

describe('dash-hooks hook path keeps the reader lease', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: HookLease.NOW });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    process.exitCode = undefined;
  });

  it('writes the lease for a hook event that writes no heartbeat when the relay is configured', async () => {
    await HookLease.configureRelay();

    await HookRun.execute();

    expect(await scenario.state.heartbeats(AskScenario.SESSION)).toEqual([]);
    expect(HookLease.fresh(9 * 60_000)).toBe(true);
  });

  it('logs a failed renewal under reader-lease and still completes the hook', async () => {
    await HookLease.configureRelay();
    vi.spyOn(HookReaderLease, 'renew').mockRejectedValue(
      new Error('disk is full'),
    );

    await HookRun.execute();

    expect(await scenario.state.log()).toMatch(/ reader-lease pid=\d+ /);
    expect(await scenario.state.log()).toContain('disk is full');
    expect(process.exitCode).toBe(0);
  });
});

describe('dash-hooks loading the tool server', () => {
  const isToolServerModule = (url: string) =>
    /@modelcontextprotocol|\/services\/tool-server\/|\/cli\/mcp-command\./.test(
      url,
    );

  it.each([
    { title: '--help', args: ['--help'], stdin: '' },
    {
      title: 'a hook event',
      args: ['session-start'],
      stdin: JSON.stringify(
        RecordedPayloads.for('session-start', {
          cwd: '/scratch',
          transcriptPath: 'unused',
        }),
      ),
    },
  ])('loads none of its modules for $title', async ({ args, stdin }) => {
    const loaded = await ModuleLoadRecorder.run({
      stateDirectory: scenario.state.directory,
      args,
      stdin,
    });

    expect(loaded.filter(isToolServerModule)).toEqual([]);
  });

  it('loads its modules for mcp', async () => {
    const loaded = await ModuleLoadRecorder.run({
      stateDirectory: scenario.state.directory,
      args: ['mcp'],
      stdin: '',
    });

    expect(loaded.filter(isToolServerModule)).not.toEqual([]);
  });
});
