import { mkdir } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AskScenario } from '#src/__tests__/support/ask-scenario/ask-scenario.js';
import { CheckFailedError } from '#src/__tests__/support/failing-checks/check-failed-error.js';
import { MissionNotes } from '#src/__tests__/support/mission-notes/mission-notes.js';
import { InProcessHook } from '#src/__tests__/support/in-process-hook/in-process-hook.js';
import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';
import { RedirectScenario } from '#src/__tests__/support/redirect-scenario/redirect-scenario.js';
import { DashHooksCommand } from '#src/cli/dash-hooks-command.js';
import { AskRedirectReason } from '#src/services/ask-redirect/ask-redirect-reason.js';
import { MetricsTeeLauncher } from '#src/services/metrics-tee-launcher/metrics-tee-launcher.js';
import { HookReaderLease } from '#src/services/reader-lease/hook-reader-lease.js';
import { RelayLauncher } from '#src/services/relay-launcher/relay-launcher.js';

let scenario: RedirectScenario;

beforeEach(async () => {
  scenario = new RedirectScenario();
  await scenario.setUp();
  scenario.registerToolServer();
  await scenario.startMission();
  await scenario.state.installBenchService();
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
    vi.spyOn(RelayLauncher, 'startIfNeeded').mockThrow(
      new CheckFailedError('spawn failed'),
    );

    await InProcessHook.execute({ scenario, stdin: scenario.stdin() });

    expect(write.mock.calls).toEqual([[Printed.REFUSAL]]);
    expect(await scenario.state.log()).toMatch(
      / pre-tool-use pid=\d+ CheckFailedError/,
    );
    expect(process.exitCode).toBe(0);
  });
});

interface MissionStartOverrides {
  agent_id?: string;
  tool_response?: { exit_code: number };
}

class MissionStart {
  static stdin(command: string, overrides: MissionStartOverrides = {}) {
    return JSON.stringify({
      session_id: AskScenario.SESSION,
      cwd: scenario.workspace,
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      tool_input: { command },
      tool_response: { stdout: '' },
      ...overrides,
    });
  }

  static async run(stdin: string): Promise<string[]> {
    const write = Printed.capture();

    await InProcessHook.execute({ scenario, command: 'mission-memory', stdin });

    return write.mock.calls.map(([text]) => String(text));
  }

  static installCopy(): Promise<void> {
    return MissionNotes.install({
      directory: scenario.hooksConfig.missionMemoryDirectory,
      notes: [MissionNotes.handoff()],
    });
  }
}

describe('dash-hooks mission-memory after a mission start, in this process', () => {
  it('prints the notes', async () => {
    await MissionStart.installCopy();

    const printed = await MissionStart.run(
      MissionStart.stdin('flight-rules mission start epic 978'),
    );

    expect(printed).toHaveLength(1);
    expect(JSON.parse(printed[0] ?? '')).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PostToolUse',
        additionalContext: expect.stringContaining(
          'Mission memory for epic acme/widgets#978',
        ),
      },
    });
  });

  it('waits for a copy that arrives after the mission starts', async () => {
    await mkdir(scenario.hooksConfig.missionMemoryDirectory, {
      recursive: true,
    });
    const hook = MissionStart.run(
      MissionStart.stdin('flight-rules mission start epic 978'),
    );
    const arrivesAt = performance.now() + 300;
    await RealWait.until(
      () => performance.now() >= arrivesAt,
      'the hook to have looked for the copy',
    );
    await MissionStart.installCopy();

    expect((await hook)[0]).toContain('> whereThingsStand: Half done.');
  });

  it('prints the not-loaded line when no copy arrives within 3 seconds, inside the deadline', async () => {
    await mkdir(scenario.hooksConfig.missionMemoryDirectory, {
      recursive: true,
    });

    const startedAt = Date.now();
    const printed = await MissionStart.run(
      MissionStart.stdin('flight-rules mission start epic 978'),
    );
    const tookMs = Date.now() - startedAt;

    expect(printed[0]).toContain(
      'The notes kept for epic acme/widgets#978 are not loaded yet.',
    );
    expect(tookMs).toBeGreaterThanOrEqual(2_900);
    expect(tookMs).toBeLessThan(DashHooksCommand.DEADLINE_MS);
  });
});

describe('dash-hooks mission-memory when there is nothing to add, in this process', () => {
  it.each([
    ['another Bash command', 'git status', {}],
    ['a mission stop', 'flight-rules mission stop', {}],
    [
      'a failed start',
      'flight-rules mission start epic 978',
      { tool_response: { exit_code: 1 } },
    ],
    [
      'a start by a subagent',
      'flight-rules mission start epic 978',
      { agent_id: 'agent-7' },
    ],
  ])('prints nothing for %s', async (_name, command, overrides) => {
    await MissionStart.installCopy();

    expect(
      await MissionStart.run(MissionStart.stdin(command, overrides)),
    ).toEqual([]);
  });

  it('prints nothing when the session turns out to run no mission', async () => {
    await scenario.endMission();
    await MissionStart.installCopy();

    expect(
      await MissionStart.run(
        MissionStart.stdin('flight-rules mission start epic 978'),
      ),
    ).toEqual([]);
  });
});
