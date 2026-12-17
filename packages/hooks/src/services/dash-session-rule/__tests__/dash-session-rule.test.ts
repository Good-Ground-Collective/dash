import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AskScenario } from '#src/__tests__/support/ask-scenario/ask-scenario.js';
import { CheckFailedError } from '#src/__tests__/support/failing-checks/check-failed-error.js';
import { FailingMissionFinder } from '#src/__tests__/support/failing-checks/failing-mission-finder.js';
import { RedirectScenario } from '#src/__tests__/support/redirect-scenario/redirect-scenario.js';

let scenario: RedirectScenario;

beforeEach(async () => {
  scenario = new RedirectScenario();
  await scenario.setUp();
});

afterEach(async () => {
  await scenario.remove();
});

describe('DashSessionRule.asksByRoleOrAway', () => {
  it('is false for a worker while the owner is present, even in a mission', async () => {
    await scenario.startMission();

    expect(await scenario.rule().asksByRoleOrAway(AskScenario.SESSION)).toBe(
      false,
    );
  });

  it('is true for an orchestrator, and for any session while the owner is away', async () => {
    await scenario.setRole('orchestrator');
    expect(await scenario.rule().asksByRoleOrAway(AskScenario.SESSION)).toBe(
      true,
    );

    await scenario.setRole('worker');
    await scenario.setAway(true);
    expect(await scenario.rule().asksByRoleOrAway(AskScenario.SESSION)).toBe(
      true,
    );
  });
});

describe('DashSessionRule.asksInDashGivenToolServer', () => {
  it('adds a running mission to the orchestrator and away cases, with no tool server needed', async () => {
    expect(
      await scenario.rule().asksInDashGivenToolServer(AskScenario.SESSION),
    ).toBe(false);

    await scenario.startMission();

    expect(
      await scenario.rule().asksInDashGivenToolServer(AskScenario.SESSION),
    ).toBe(true);
  });

  it('fails when the mission check fails and neither role nor away already answers', async () => {
    const rule = scenario.rule({
      missions: new FailingMissionFinder(),
    });

    await expect(
      rule.asksInDashGivenToolServer(AskScenario.SESSION),
    ).rejects.toBeInstanceOf(CheckFailedError);
  });
});

describe('DashSessionRule.runsMissionInDash', () => {
  it('is false for a mission while no tool server runs', async () => {
    await scenario.startMission();

    expect(await scenario.rule().runsMissionInDash(AskScenario.SESSION)).toBe(
      false,
    );
  });

  it('is true for a mission while the tool server runs', async () => {
    await scenario.startMission();
    scenario.registerToolServer();

    expect(await scenario.rule().runsMissionInDash(AskScenario.SESSION)).toBe(
      true,
    );
  });

  it('is false with no mission, and false again once the mission has ended', async () => {
    scenario.registerToolServer();
    expect(await scenario.rule().runsMissionInDash(AskScenario.SESSION)).toBe(
      false,
    );

    await scenario.startMission();
    await scenario.endMission();

    expect(await scenario.rule().runsMissionInDash(AskScenario.SESSION)).toBe(
      false,
    );
  });

  it('logs a failing mission check and answers false', async () => {
    scenario.registerToolServer();
    const rule = scenario.rule({
      missions: new FailingMissionFinder(),
    });

    expect(await rule.runsMissionInDash(AskScenario.SESSION)).toBe(false);
    expect(scenario.log.failures.map(({ event }) => event)).toEqual([
      'running-mission',
    ]);
  });
});
