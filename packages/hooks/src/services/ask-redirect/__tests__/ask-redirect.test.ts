import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CheckFailedError } from '#src/__tests__/support/failing-checks/check-failed-error.js';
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

  it.each([
    ['with no away flag', async () => undefined],
    ['while the owner is away', () => scenario.setAway(true)],
    ['while the owner is present', () => scenario.setAway(false)],
  ])(
    'turns the question away in an ordinary session %s',
    async (_case, set) => {
      await set();

      expect(
        await scenario.redirect().refusalFor(scenario.invocation()),
      ).toEqual(refusal);
    },
  );

  it('turns away a subagent’s question like the main agent’s', async () => {
    expect(
      await scenario
        .redirect()
        .refusalFor(scenario.invocation({ stdin: scenario.subagentStdin() })),
    ).toEqual(refusal);
  });
});

describe('AskRedirect when nothing can take the question to Dash', () => {
  beforeEach(async () => {
    await scenario.setAway(true);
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
  beforeEach(() => {
    scenario.registerToolServer();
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

  it('leaves the terminal dialog and logs it when the delivery check fails', async () => {
    vi.spyOn(RelayLauncher, 'canDeliver').mockThrow(
      new CheckFailedError('relay check failed'),
    );

    expect(
      await scenario.redirect().refusalFor(scenario.invocation()),
    ).toBeUndefined();
  });
});

describe('AskRedirect for calls it leaves alone', () => {
  beforeEach(() => {
    scenario.registerToolServer();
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
