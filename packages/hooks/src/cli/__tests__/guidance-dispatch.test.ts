import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AskScenario } from '#src/__tests__/support/ask-scenario/ask-scenario.js';
import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';
import { RecordedPayloads } from '#src/__tests__/support/recorded-payloads.js';
import { RedirectScenario } from '#src/__tests__/support/redirect-scenario/redirect-scenario.js';
import { AskRedirectReason } from '#src/services/ask-redirect/ask-redirect-reason.js';

let scenario: RedirectScenario;

beforeEach(async () => {
  scenario = new RedirectScenario();
  await scenario.setUp();
});

afterEach(async () => {
  await scenario.remove();
});

class AskHook {
  static stdin(): string {
    return scenario.stdin({ cwd: scenario.state.directory });
  }

  static run(harness: 'claude-code' | 'codex' = 'claude-code') {
    return scenario.runHook({
      command: 'pre-tool-use',
      harness,
      stdin: AskHook.stdin(),
    });
  }

  static async statuses(): Promise<string[]> {
    return (await scenario.state.heartbeats(AskScenario.SESSION)).map(
      ({ payload }) => payload.status,
    );
  }
}

describe('dash-hooks pre-tool-use turning AskUserQuestion away', () => {
  beforeEach(async () => {
    scenario.registerToolServer();
    await scenario.startMission();
  });

  it('prints only the refusal during a mission, with no question and no heartbeat, and does not hold the hook', async () => {
    const result = await AskHook.run();

    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout.trimEnd().split('\n')).toHaveLength(1);
    expect(JSON.parse(result.stdout)).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: AskRedirectReason.text(),
      },
    });
    expect(await AskHook.statuses()).toEqual([]);
    expect((await scenario.outbox()).questions).toEqual([]);
  });

  it('turns away a subagent’s question like the main agent’s', async () => {
    const result = await scenario.runHook({
      command: 'pre-tool-use',
      stdin: JSON.stringify({
        ...JSON.parse(AskHook.stdin()),
        agent_id: 'agent-7',
        agent_type: 'general-purpose',
      }),
    });

    expect(
      JSON.parse(result.stdout).hookSpecificOutput.permissionDecision,
    ).toBe('deny');
  });

  it('prints nothing for Codex, even in a mission', async () => {
    const result = await AskHook.run('codex');

    expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
    expect((await scenario.outbox()).questions).toEqual([]);
  });
});

describe('dash-hooks pre-tool-use turning away an orchestrator’s or an away session’s question', () => {
  it.each([
    ['an orchestrator session', () => scenario.setRole('orchestrator')],
    ['an away session', () => scenario.setAway(true)],
  ])(
    'prints the refusal once for %s, holds no question, and exits without an answer',
    async (_name, prepare) => {
      scenario.registerToolServer();
      await prepare();

      const result = await AskHook.run();

      expect(result.code).toBe(0);
      expect(result.stdout.trimEnd().split('\n')).toHaveLength(1);
      expect(JSON.parse(result.stdout)).toEqual({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: AskRedirectReason.text(),
        },
      });
      expect((await scenario.outbox()).questions).toEqual([]);
    },
  );
});

describe('dash-hooks pre-tool-use turning away leaves the session’s status', () => {
  it('as it was, where a question heartbeat would have replaced it', async () => {
    scenario.registerToolServer();
    await scenario.startMission();
    await scenario.state.run(
      'user-prompt-submit',
      RecordedPayloads.for('user-prompt-submit', {
        cwd: scenario.state.directory,
        transcriptPath: 'unused',
      }),
    );
    const before = await scenario.state.heartbeats(AskScenario.SESSION);

    await AskHook.run();

    expect(await scenario.state.heartbeats(AskScenario.SESSION)).toEqual(
      before,
    );
    expect(await AskHook.statuses()).not.toContain('question');
  });
});

describe('dash-hooks pre-tool-use where the terminal dialog stays', () => {
  it('leaves a worker with no mission and the owner present, and writes the question heartbeat as before', async () => {
    scenario.registerToolServer();

    const result = await AskHook.run();

    expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
    expect(await AskHook.statuses()).toEqual(['question']);
  });

  it('leaves a mission’s question when no tool server is running', async () => {
    await scenario.startMission();

    const result = await AskHook.run();

    expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
    expect(await AskHook.statuses()).toEqual(['question']);
  });

  it('still holds an orchestrator’s question for Dash when no tool server is running, as before', async () => {
    await scenario.setRole('orchestrator');

    const running = AskHook.run();
    const id = await RealWait.untilFound(
      async () => (await scenario.outbox()).questions[0]?.id,
      'the hook to write a question',
    );
    await scenario.answerWith(id, [
      { question: 'Pick a color', selected: ['Green'] },
      { question: 'Pick toppings', selected: ['Cheese'] },
    ]);
    const result = await running;

    expect(
      JSON.parse(result.stdout).hookSpecificOutput.permissionDecisionReason,
    ).toBe('Answered in Dash');
  });
});
