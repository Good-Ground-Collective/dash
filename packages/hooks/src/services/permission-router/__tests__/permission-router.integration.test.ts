import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FailingMissionFinder } from '#src/__tests__/support/failing-checks/failing-mission-finder.js';
import { RedirectScenario } from '#src/__tests__/support/redirect-scenario/redirect-scenario.js';
import { HooksConfig } from '#src/config/hooks-config.js';
import { AwayWatcher } from '#src/services/away-watcher/away-watcher.js';
import { MailboxPermissionRouter } from '#src/services/permission-router/permission-router.js';
import type { DashSessionRule } from '#src/services/dash-session-rule/dash-session-rule.js';

let scenario: RedirectScenario;

beforeEach(async () => {
  scenario = new RedirectScenario();
  await scenario.setUp();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await scenario.remove();
});

class MissionRouting {
  static routes(rule: DashSessionRule = scenario.rule()): Promise<boolean> {
    return scenario
      .permissionRouter({ rule })
      .routes(scenario.permissionInvocation());
  }
}

describe('MailboxPermissionRouter routing a mission', () => {
  it('routes a running mission while its tool server runs and the owner is at the terminal', async () => {
    scenario.registerToolServer();
    await scenario.startMission();

    expect(await MissionRouting.routes()).toBe(true);
  });

  it('leaves a mission’s prompts in the terminal while its tool server is not running', async () => {
    await scenario.startMission();

    expect(await MissionRouting.routes()).toBe(false);
  });

  it('leaves the prompts in the terminal once the mission has ended', async () => {
    scenario.registerToolServer();
    await scenario.startMission();
    await scenario.endMission();

    expect(await MissionRouting.routes()).toBe(false);
  });

  it('still routes an away prompt of a mission when no tool server runs', async () => {
    await scenario.startMission();
    await scenario.setAway(true);

    expect(await MissionRouting.routes()).toBe(true);
  });
});

describe('MailboxPermissionRouter routing when the mission check fails', () => {
  beforeEach(() => {
    scenario.registerToolServer();
  });

  it.each([
    ['an orchestrator session', () => scenario.setRole('orchestrator')],
    ['an away session', () => scenario.setAway(true)],
  ])('routes %s, without logging it', async (_case, arrange) => {
    await arrange();

    expect(
      await MissionRouting.routes(
        scenario.rule({ missions: new FailingMissionFinder() }),
      ),
    ).toBe(true);
    expect(scenario.log.failures).toEqual([]);
  });

  it('keeps a worker’s prompt in the terminal and logs the failure', async () => {
    expect(
      await MissionRouting.routes(
        scenario.rule({ missions: new FailingMissionFinder() }),
      ),
    ).toBe(false);
    expect(scenario.log.failures.map(({ event }) => event)).toEqual([
      'running-mission',
    ]);
  });
});

describe('MailboxPermissionRouter holding a mission’s prompt', () => {
  beforeEach(async () => {
    scenario.registerToolServer();
    await scenario.startMission();
  });

  it('does not watch "I\'m away" for a mission, and prints Dash’s decision', async () => {
    await scenario.setAway(false);
    const watch = vi.spyOn(AwayWatcher.prototype, 'watch');

    const output = await scenario.askPermission(
      async (questionId) => {
        await scenario.decide(questionId, { decision: { behavior: 'allow' } });
      },
      { subject: scenario.permissionRouter({ rule: scenario.rule() }) },
    );

    expect(watch).not.toHaveBeenCalled();
    expect(output?.hookSpecificOutput.decision.behavior).toBe('allow');
  });

  it('gives the prompt back unanswered to the terminal when Dash does not answer in time', async () => {
    const output = await scenario.askPermission(async () => undefined, {
      subject: scenario.permissionRouter({
        rule: scenario.rule(),
        waitMs: 150,
      }),
    });

    expect(output).toBeUndefined();
    expect((await scenario.outbox()).answers[0]?.payload).toMatchObject({
      outcome: 'withdrawn',
      reason: 'agent',
    });
  });

  it('keeps watching "I\'m away" for an away prompt when the mission check fails', async () => {
    await scenario.setAway(true);
    const rule = scenario.rule({ missions: new FailingMissionFinder() });

    const output = await scenario.askPermission(
      async () => {
        await scenario.setAway(false);
      },
      { subject: scenario.permissionRouter({ rule }) },
    );

    expect(output).toBeUndefined();
    expect((await scenario.outbox()).answers[0]?.payload).toMatchObject({
      outcome: 'withdrawn',
      reason: 'away-off',
    });
  });
});

describe('MailboxPermissionRouter routing in a task session', () => {
  it('stands aside when DASH_TASK_ID is set, where it would route otherwise', async () => {
    await scenario.setRole('orchestrator');
    const invocation = scenario.permissionInvocation();
    const taskConfig = HooksConfig.fromEnvironment({
      DASH_TASK_ID: 'task-1',
      DASH_STATE_DIR: scenario.state.directory,
      AGENTIC_STATE_DIR: scenario.state.config.mailboxRoot,
    });

    expect(await scenario.permissionRouter().routes(invocation)).toBe(true);
    expect(
      await new MailboxPermissionRouter({ config: taskConfig }).routes(
        invocation,
      ),
    ).toBe(false);
  });
});
