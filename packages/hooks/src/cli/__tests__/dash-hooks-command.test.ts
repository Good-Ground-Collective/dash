import type { ChildProcess } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AskScenario } from '#src/__tests__/support/ask-scenario/ask-scenario.js';
import { DashHooksCommand } from '#src/cli/dash-hooks-command.js';
import { MetricsTeeLauncher } from '#src/services/metrics-tee-launcher/metrics-tee-launcher.js';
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

    await DashHooksCommand['startRelay'](scenario.state.config);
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
