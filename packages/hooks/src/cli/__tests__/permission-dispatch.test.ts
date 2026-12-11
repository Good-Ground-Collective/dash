import type { ChildProcess } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AskScenario } from '#src/__tests__/support/ask-scenario/ask-scenario.js';
import { HookProcess } from '#src/__tests__/support/hook-process/hook-process.js';
import { PermissionDispatch } from '#src/cli/permission-dispatch.js';
import { RecordedPayloads } from '#src/__tests__/support/recorded-payloads.js';
import { PermissionScenario } from '#src/__tests__/support/permission-scenario/permission-scenario.js';

let scenario: PermissionScenario;

beforeEach(async () => {
  scenario = new PermissionScenario();
  await scenario.setUp();
});

afterEach(async () => {
  await scenario.remove();
});

class Notifications {
  static run() {
    return HookProcess.run({
      stateDirectory: scenario.state.directory,
      command: 'notification',
      stdin: JSON.stringify({
        session_id: AskScenario.SESSION,
        cwd: scenario.state.directory,
        hook_event_name: 'Notification',
        message: 'Claude needs your permission to use Bash',
        notification_type: 'permission_prompt',
      }),
    });
  }
}

describe('dash-hooks permission-request for a prompt that stays in the terminal', () => {
  it('prints nothing and sends no ask, and the permission_prompt notification then writes the one question heartbeat', async () => {
    const result = await scenario.runPermissionProcess();

    expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
    expect((await scenario.outbox()).questions).toEqual([]);
    expect(await scenario.questionHeartbeats()).toEqual([]);

    await Notifications.run();

    const [only, ...others] = await scenario.questionHeartbeats();
    expect(others).toEqual([]);
    expect(only?.payload.question).toEqual({
      text: 'Claude needs your permission to use Bash',
    });
  });

  it('writes no heartbeat and no ask when the relay is not configured, until the notification', async () => {
    await scenario.setRole('orchestrator');

    const result = await scenario.runPermissionProcess({ relayed: false });

    expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
    expect((await scenario.outbox()).questions).toEqual([]);
    expect(await scenario.questionHeartbeats()).toEqual([]);

    await Notifications.run();

    expect(await scenario.questionHeartbeats()).toHaveLength(1);
  });

  it('writes nothing of its own for AskUserQuestion, which PreToolUse handles', async () => {
    await scenario.setRole('orchestrator');

    const result = await scenario.runPermissionProcess({
      stdin: scenario.permissionStdin({
        toolName: 'AskUserQuestion',
        cwd: scenario.state.directory,
      }),
    });

    expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
    expect((await scenario.outbox()).questions).toEqual([]);
    expect(await scenario.questionHeartbeats()).toEqual([]);
  });
});

describe('dash-hooks permission-request for a Bash call that turns the sandbox off', () => {
  it('sends no ask and prints nothing, so the terminal prompt decides', async () => {
    await scenario.setRole('orchestrator');

    const result = await scenario.runPermissionProcess({
      stdin: scenario.permissionStdin({
        toolInput: {
          command: 'touch ~/probe',
          dangerouslyDisableSandbox: true,
        },
        cwd: scenario.state.directory,
      }),
    });

    expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
    expect((await scenario.outbox()).questions).toEqual([]);
  });
});

describe('dash-hooks permission-request for a prompt that goes to Dash', () => {
  it('holds for Dash, prints the decision, and sends the ask without a question heartbeat', async () => {
    await scenario.setRole('orchestrator');

    const running = scenario.runPermissionProcess();
    const id = await scenario.waitForQuestionId();
    await scenario.decide(id, { decision: { behavior: 'allow' } });
    const result = await running;

    expect(result.code).toBe(0);
    expect(result.stdout).toBe(
      '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}\n',
    );
    expect(await scenario.questionHeartbeats()).toEqual([]);
    expect(
      await scenario.outbox().then(({ questions }) => questions),
    ).toHaveLength(1);
  });

  it('prints a deny with the owner’s note', async () => {
    await scenario.setRole('orchestrator');

    const running = scenario.runPermissionProcess();
    const id = await scenario.waitForQuestionId();
    await scenario.decide(id, {
      decision: { behavior: 'deny', note: 'Use staging' },
    });
    const result = await running;

    expect(JSON.parse(result.stdout)).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PermissionRequest',
        decision: { behavior: 'deny', message: 'Use staging' },
      },
    });
  });
});

describe('dash-hooks permission-request notifications and signals', () => {
  it('adds no second question heartbeat when the permission_prompt notification follows', async () => {
    await scenario.setRole('orchestrator');
    const running = scenario.runPermissionProcess();
    const id = await scenario.waitForQuestionId();

    const notified = await Notifications.run();
    await scenario.decide(id, { decision: { behavior: 'allow' } });
    await running;

    expect(notified.code).toBe(0);
    expect(await scenario.questionHeartbeats()).toEqual([]);
  });

  it('withdraws the ask and prints nothing when it is sent SIGTERM, as Claude Code does when the prompt is answered No', async () => {
    await scenario.setRole('orchestrator');
    let child: ChildProcess | undefined;

    const running = scenario.runPermissionProcess({
      onStart: (started) => {
        child = started;
      },
    });
    await scenario.waitForQuestionId();
    child?.kill('SIGTERM');
    const result = await running;

    expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
    const { questions, answers } = await scenario.outbox();
    expect(answers).toHaveLength(1);
    expect(answers[0]?.payload).toMatchObject({
      questionId: questions[0]?.id,
      outcome: 'withdrawn',
      reason: 'agent',
    });
    expect(await scenario.questionHeartbeats()).toEqual([]);
  });
});

describe('dash-hooks post-tool-use for a prompt held for Dash', () => {
  it.each(['post-tool-use', 'post-tool-use-failure'] as const)(
    'ends without a withdrawal, and the ask closes as answered in the terminal, when %s reports its tool ran',
    async (event) => {
      await scenario.setRole('orchestrator');
      const running = scenario.runPermissionProcess();
      await scenario.waitForQuestionId();

      const ran = await HookProcess.run({
        stateDirectory: scenario.state.directory,
        command: event,
        stdin: scenario.permissionStdin({
          event,
          cwd: scenario.state.directory,
        }),
        env: { AGENTIC_STATE_DIR: scenario.state.config.mailboxRoot },
      });
      const result = await running;

      expect(ran).toEqual({ code: 0, stdout: '', stderr: '' });
      expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
      const { questions, answers } = await scenario.outbox();
      expect(answers).toHaveLength(1);
      expect(answers[0]?.payload).toEqual({
        questionId: questions[0]?.id,
        sessionId: AskScenario.SESSION,
        outcome: 'answered',
        answeredIn: 'terminal',
        answers: [],
      });
    },
  );
});

describe('PermissionDispatch.ask for a routed prompt that goes back to the terminal undecided', () => {
  it('writes the one question heartbeat, naming the tool, when the wait runs out and the withdrawal is never delivered', async () => {
    await scenario.dispatchAsk({ waitMs: 200, deliveryWaitMs: 300 });

    expect(await scenario.questionTexts()).toEqual([
      PermissionScenario.FALLBACK_TEXT,
    ]);
  });

  it('writes the one heartbeat when "I\'m away" turns off', async () => {
    await scenario.setAway(true);
    const running = scenario.dispatchAsk({ deliveryWaitMs: 0 });
    await scenario.waitForQuestions(1);
    await scenario.setAway(false);
    await running;

    expect(await scenario.questionTexts()).toEqual([
      PermissionScenario.FALLBACK_TEXT,
    ]);
  });

  it('writes the one heartbeat, and still fails, when the router throws', async () => {
    await scenario.setRole('orchestrator');
    const running = scenario.dispatchAsk({ deliveryWaitMs: 0 });
    const [question] = await scenario.waitForQuestions(1);
    await scenario.garbleAnswer(question?.id ?? '');

    await expect(running).rejects.toThrow();
    expect(await scenario.questionTexts()).toEqual([
      PermissionScenario.FALLBACK_TEXT,
    ]);
  });
});

describe('PermissionDispatch.ask for a routed prompt that ends with a signal or the tool running', () => {
  it('writes nothing after a signal, as when the prompt is answered No', async () => {
    await scenario.setRole('orchestrator');
    const running = scenario.dispatchAsk({ deliveryWaitMs: 0 });
    await scenario.waitForQuestions(1);
    process.emit('SIGTERM');
    await running;

    expect(await scenario.questionHeartbeats()).toEqual([]);
  });

  it('writes nothing after the tool ran, as when the prompt is answered Yes', async () => {
    await scenario.setRole('orchestrator');
    const running = scenario.dispatchAsk({ deliveryWaitMs: 0 });
    await scenario.waitForQuestions(1);
    await scenario.closeAskAsToolRan();
    await running;

    expect(await scenario.questionHeartbeats()).toEqual([]);
  });
});

describe('PermissionDispatch.ask for a routed prompt that waits for its withdrawal to be delivered', () => {
  it('waits for the withdrawal to be delivered, then writes the heartbeat', async () => {
    const running = scenario.dispatchAsk({
      waitMs: 200,
      deliveryWaitMs: 10_000,
    });
    const file = await scenario.waitForWithdrawal();

    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await scenario.questionHeartbeats()).toEqual([]);

    await rm(file);
    await running;

    expect(await scenario.questionTexts()).toEqual([
      PermissionScenario.FALLBACK_TEXT,
    ]);
  });

  it.each([
    ['a signal', () => process.emit('SIGTERM')],
    ['the tool running', async () => scenario.closeAskAsToolRan()],
  ])(
    'writes nothing when %s comes during the wait for delivery',
    async (_name, happen) => {
      const running = scenario.dispatchAsk({
        waitMs: 100,
        deliveryWaitMs: 10_000,
      });
      await scenario.waitForWithdrawal();
      await happen();
      await running;

      expect(await scenario.questionHeartbeats()).toEqual([]);
    },
  );
});

describe('PermissionDispatch.ask for a routed prompt whose notification is still to come', () => {
  it('takes the permission_prompt notification that follows an early end, and no later one', async () => {
    await scenario.setAway(true);
    const running = scenario.dispatchAsk({ deliveryWaitMs: 0 });
    await scenario.waitForQuestions(1);
    await scenario.setAway(false);
    await running;
    const notify = async () =>
      scenario.state.run(
        'notification',
        RecordedPayloads.for('notification', {
          cwd: scenario.state.directory,
          transcriptPath: 'unused',
        }),
      );

    expect(await notify()).toBeUndefined();
    expect((await notify())?.payload.status).toBe('question');
  });
});

describe('PermissionDispatch.routes', () => {
  it('keeps the prompt in the terminal and logs the error when the routing check throws', async () => {
    await scenario.setRole('orchestrator');

    const routed = await PermissionDispatch.routes({
      config: scenario.state.config,
      // SAFETY: a missing relay config the readiness check cannot read, to make the check throw.
      relayConfig: null as never,
      invocation: {
        command: 'permission-request',
        harness: 'claude-code',
        stdin: scenario.permissionStdin(),
      },
    });

    expect(routed).toBe(false);
    expect(await readFile(scenario.state.config.logPath, 'utf8')).toContain(
      'Cannot read properties of null',
    );
  });
});
