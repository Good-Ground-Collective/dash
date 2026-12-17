import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CheckFailedError } from '#src/__tests__/support/failing-checks/check-failed-error.js';
import { FailingMissionFinder } from '#src/__tests__/support/failing-checks/failing-mission-finder.js';
import { FailingToolServerRegistry } from '#src/__tests__/support/failing-checks/failing-tool-server-registry.js';
import { RedirectScenario } from '#src/__tests__/support/redirect-scenario/redirect-scenario.js';
import { AskRedirectReason } from '#src/services/ask-redirect/ask-redirect-reason.js';
import { RelayLauncher } from '#src/services/relay-launcher/relay-launcher.js';

let scenario: RedirectScenario;

beforeEach(async () => {
  scenario = new RedirectScenario();
  await scenario.setUp();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await scenario.remove();
});

const refusal = {
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision: 'deny',
    permissionDecisionReason: AskRedirectReason.text(),
  },
};

describe('AskRedirect with the tool server running and mail deliverable', () => {
  beforeEach(() => {
    scenario.registerToolServer();
  });

  it('turns the question away during a mission, with the owner at the terminal', async () => {
    await scenario.startMission();

    expect(await scenario.redirect().refusalFor(scenario.invocation())).toEqual(
      refusal,
    );
  });

  it('turns the question away during a mission while the owner is away', async () => {
    await scenario.startMission();
    await scenario.setAway(true);

    expect(await scenario.redirect().refusalFor(scenario.invocation())).toEqual(
      refusal,
    );
  });

  it('turns the question away in an orchestrator session with no mission', async () => {
    await scenario.setRole('orchestrator');

    expect(await scenario.redirect().refusalFor(scenario.invocation())).toEqual(
      refusal,
    );
  });

  it('turns the question away in a session with no mission while the owner is away', async () => {
    await scenario.setAway(true);

    expect(await scenario.redirect().refusalFor(scenario.invocation())).toEqual(
      refusal,
    );
  });

  it('leaves the terminal dialog in a session with no mission while the owner is present', async () => {
    expect(
      await scenario.redirect().refusalFor(scenario.invocation()),
    ).toBeUndefined();
  });

  it('turns away a subagent’s question like the main agent’s, by the parent’s session', async () => {
    await scenario.startMission();

    expect(
      await scenario
        .redirect()
        .refusalFor(scenario.invocation({ stdin: scenario.subagentStdin() })),
    ).toEqual(refusal);
  });
});

describe('AskRedirect following a mission through flight-rules’ marker', () => {
  beforeEach(() => {
    scenario.registerToolServer();
  });

  it('leaves the terminal dialog once a mission has stopped or completed and flight-rules removed its marker', async () => {
    await scenario.startMission();
    await scenario.endMission();

    expect(
      await scenario.redirect().refusalFor(scenario.invocation()),
    ).toBeUndefined();
    expect(scenario.log.failures).toEqual([]);
  });

  it('turns the question away again when the session is resumed into its mission', async () => {
    await scenario.startMission();
    await scenario.endMission();
    await scenario.startMission();

    expect(await scenario.redirect().refusalFor(scenario.invocation())).toEqual(
      refusal,
    );
  });
});

describe('AskRedirect when nothing can take the question to Dash', () => {
  beforeEach(async () => {
    await scenario.startMission();
  });

  it('leaves the terminal dialog when no tool server is registered', async () => {
    expect(
      await scenario.redirect().refusalFor(scenario.invocation()),
    ).toBeUndefined();
  });

  it('leaves the terminal dialog when the registered tool server has exited', async () => {
    await scenario.registerDeadToolServer();

    expect(
      await scenario.redirect().refusalFor(scenario.invocation()),
    ).toBeUndefined();
  });

  it('leaves the terminal dialog when the tool server record is from before the last boot', async () => {
    scenario.registerToolServer();
    await scenario.ageToolServerRecord();

    expect(
      await scenario.redirect().refusalFor(scenario.invocation()),
    ).toBeUndefined();
  });

  it('leaves the terminal dialog when nothing can deliver mail', async () => {
    scenario.registerToolServer();

    expect(
      await scenario
        .redirect({ deliverable: false })
        .refusalFor(scenario.invocation()),
    ).toBeUndefined();
  });
});

describe('AskRedirect when a check fails', () => {
  beforeEach(async () => {
    scenario.registerToolServer();
    await scenario.startMission();
  });

  afterEach(() => {
    expect(scenario.log.failures.map(({ event }) => event)).toEqual([
      'ask-redirect',
    ]);
  });

  it('leaves the terminal dialog and logs it when the tool server check fails', async () => {
    const rule = scenario.rule({ registry: new FailingToolServerRegistry() });

    expect(
      await scenario.redirect({ rule }).refusalFor(scenario.invocation()),
    ).toBeUndefined();
  });

  it('leaves the terminal dialog and logs it when the mission check fails', async () => {
    const rule = scenario.rule({ missions: new FailingMissionFinder() });

    expect(
      await scenario.redirect({ rule }).refusalFor(scenario.invocation()),
    ).toBeUndefined();
  });

  it('leaves the terminal dialog and logs it when the delivery check fails', async () => {
    vi.spyOn(RelayLauncher, 'canDeliver').mockThrow(
      new CheckFailedError('relay check failed'),
    );

    expect(
      await scenario.redirect().refusalFor(scenario.invocation()),
    ).toBeUndefined();
  });

  it('leaves the terminal dialog and logs it when the role and away check fails', async () => {
    const rule = scenario.rule();
    vi.spyOn(rule, 'asksByRoleOrAway').mockRejectedValue(
      new CheckFailedError('presence failed'),
    );

    expect(
      await scenario.redirect({ rule }).refusalFor(scenario.invocation()),
    ).toBeUndefined();
  });
});

describe('AskRedirect for calls it leaves alone', () => {
  beforeEach(async () => {
    scenario.registerToolServer();
    await scenario.startMission();
  });

  it.each([
    ['another harness', () => ({ harness: 'codex' as const })],
    ['another event', () => ({ command: 'permission-request' })],
    ['unreadable input', () => ({ stdin: 'not json' })],
    ['another tool', () => ({ stdin: scenario.stdin({ toolName: 'Read' }) })],
  ])('returns nothing for %s', async (_case, overrides) => {
    expect(
      await scenario.redirect().refusalFor(scenario.invocation(overrides())),
    ).toBeUndefined();
    expect(scenario.log.failures).toEqual([]);
  });
});
