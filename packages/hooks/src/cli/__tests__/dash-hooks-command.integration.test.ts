import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AskScenario } from '#src/__tests__/support/ask-scenario/ask-scenario.js';
import { FailingChecks } from '#src/__tests__/support/failing-checks/failing-checks.js';
import { InProcessHook } from '#src/__tests__/support/in-process-hook/in-process-hook.js';
import { RedirectScenario } from '#src/__tests__/support/redirect-scenario/redirect-scenario.js';
import { AskRedirectReason } from '#src/services/ask-redirect/ask-redirect-reason.js';
import { HookReaderLease } from '#src/services/reader-lease/hook-reader-lease.js';
import { MetricsTeeLauncher } from '#src/services/metrics-tee-launcher/metrics-tee-launcher.js';
import { RelayLauncher } from '#src/services/relay-launcher/relay-launcher.js';

let scenario: RedirectScenario;

beforeEach(async () => {
  scenario = new RedirectScenario();
  await scenario.setUp();
  scenario.registerToolServer();
  await scenario.startMission();
  await scenario.state.installBenchService();
  vi.stubEnv('XDG_CONFIG_HOME', scenario.state.directory);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  process.exitCode = undefined;
  await scenario.remove();
});

class Printed {
  static readonly REFUSAL = `${JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: AskRedirectReason.text(),
    },
  })}\n`;

  static capture() {
    return vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  }
}

describe('dash-hooks turning AskUserQuestion away, in this process', () => {
  it('prints only the refusal, starts the relay and the tee with an empty mailbox, renews the lease and writes no heartbeat', async () => {
    const write = Printed.capture();
    const relay = vi
      .spyOn(RelayLauncher, 'startIfNeeded')
      .mockReturnValue('running');
    const tee = vi
      .spyOn(MetricsTeeLauncher, 'startIfNeeded')
      .mockReturnValue('running');
    const renew = vi.spyOn(HookReaderLease, 'renew');

    await InProcessHook.execute({ scenario, stdin: scenario.stdin() });

    expect(write.mock.calls).toEqual([[Printed.REFUSAL]]);
    expect(relay).toHaveBeenCalledOnce();
    expect(tee).toHaveBeenCalledOnce();
    expect(renew).toHaveBeenCalledOnce();
    expect(await scenario.state.heartbeats(AskScenario.SESSION)).toEqual([]);
  });

  it('still prints the refusal, and only it, when the lease cannot be renewed', async () => {
    const write = Printed.capture();
    vi.spyOn(HookReaderLease, 'renew').mockRejectedValue(
      new Error('disk is full'),
    );

    await InProcessHook.execute({ scenario, stdin: scenario.stdin() });

    expect(write.mock.calls).toEqual([[Printed.REFUSAL]]);
    expect(await scenario.state.log()).toMatch(/ reader-lease pid=\d+ /);
    expect(process.exitCode).toBe(0);
  });

  it('still prints the refusal, and only it, when the relay cannot be started', async () => {
    const write = Printed.capture();
    vi.spyOn(RelayLauncher, 'startIfNeeded').mockImplementation(
      FailingChecks.throwing('spawn failed'),
    );

    await InProcessHook.execute({ scenario, stdin: scenario.stdin() });

    expect(write.mock.calls).toEqual([[Printed.REFUSAL]]);
    expect(await scenario.state.log()).toContain('spawn failed');
    expect(process.exitCode).toBe(0);
  });
});
