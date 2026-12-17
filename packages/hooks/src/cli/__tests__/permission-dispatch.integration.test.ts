import { rm } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { RecordedPayloads } from '#src/__tests__/support/recorded-payloads.js';
import { PermissionScenario } from '#src/__tests__/support/permission-scenario/permission-scenario.js';
import { RedirectScenario } from '#src/__tests__/support/redirect-scenario/redirect-scenario.js';

let scenario: PermissionScenario;

beforeEach(async () => {
  scenario = new PermissionScenario();
  await scenario.setUp();
});

afterEach(async () => {
  await scenario.remove();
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

describe('dash-hooks permission-request on a bench whose daemon carries the mailbox', () => {
  it('sends the ask and prints the decision with no relay configuration of its own', async () => {
    await scenario.setRole('orchestrator');

    const running = scenario.runPermissionProcess({ relayConfigured: false });
    const id = await scenario.waitForQuestionId();
    await scenario.decide(id, { decision: { behavior: 'allow' } });
    const result = await running;

    expect(result.code).toBe(0);
    expect(result.stdout).toBe(
      '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}\n',
    );
    expect((await scenario.outbox()).questions).toHaveLength(1);
  });
});

describe('dash-hooks permission-request during a running mission with the owner present', () => {
  let mission: RedirectScenario;

  beforeEach(async () => {
    mission = new RedirectScenario();
    await mission.setUp();
    await mission.startMission();
  });

  afterEach(async () => {
    await mission.remove();
  });

  it('sends the prompt to Dash while the tool server runs, prints the decision, and writes no withdrawal', async () => {
    mission.registerToolServer();

    const running = mission.runHook({
      command: 'permission-request',
      stdin: mission.permissionStdin({ cwd: mission.state.directory }),
    });
    const id = await mission.waitForQuestionId();
    await mission.decide(id, { decision: { behavior: 'allow' } });
    const result = await running;

    expect(result.code).toBe(0);
    expect(result.stdout).toBe(
      '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}\n',
    );
    expect((await mission.outbox()).questions).toHaveLength(1);
    expect((await mission.outbox()).answers).toEqual([]);
  });

  it('leaves the prompt alone, with no ask written, while no tool server runs', async () => {
    const result = await mission.runHook({
      command: 'permission-request',
      stdin: mission.permissionStdin({ cwd: mission.state.directory }),
    });

    expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
    expect((await mission.outbox()).questions).toEqual([]);
  });
});
