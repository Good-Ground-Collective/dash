import { Readable } from 'node:stream';

import { vi } from 'vitest';

import { HookEnvironment } from '#src/__tests__/support/hook-environment/hook-environment.js';
import { RedirectScenario } from '#src/__tests__/support/redirect-scenario/redirect-scenario.js';
import { DashHooksCommand } from '#src/cli/dash-hooks-command.js';

/**
 * A hook run in this process through `DashHooksCommand.main`, against a scenario's scratch state, with
 * every folder and process the hook reads from the environment pointed into the scratch state (see
 * `HookEnvironment`). The
 * caller restores the environment (`vi.unstubAllEnvs`) and the spies. It clears the deadline timer `main`
 * leaves pending on purpose, even when the hook fails, since it would exit the test run.
 */
export class InProcessHook {
  /** `stdin` is by default a tool call the heartbeat mapper writes nothing for, so the lease is the only thing the hook leaves. */
  static async execute(props: {
    scenario: RedirectScenario;
    command?: string;
    stdin?: string;
  }): Promise<void> {
    const { scenario } = props;

    vi.stubEnv('DASH_STATE_DIR', scenario.state.directory);
    vi.stubEnv('AGENTIC_STATE_DIR', scenario.state.config.mailboxRoot);
    vi.stubEnv('FLIGHT_RULES_HOME', scenario.flightRulesHome);
    vi.stubEnv('CLAUDE_CONFIG_DIR', scenario.claudeDirectory);
    HookEnvironment.isolate(scenario.state.directory);
    vi.stubEnv('CLAUDE_PID', String(RedirectScenario.CLAUDE_PID));
    // SAFETY: the hook only reads `isTTY` and the stream's text, which this readable provides.
    vi.spyOn(process, 'stdin', 'get').mockReturnValue(
      Object.assign(
        Readable.from([props.stdin ?? scenario.stdin({ toolName: 'Read' })]),
        { isTTY: false },
      ) as typeof process.stdin,
    );

    const timers = vi.spyOn(globalThis, 'setTimeout');
    try {
      await DashHooksCommand.main([props.command ?? 'pre-tool-use']);
    } finally {
      timers.mock.calls.forEach(([, delay], index) => {
        const result = timers.mock.results[index];
        if (
          delay === DashHooksCommand.DEADLINE_MS &&
          result?.type === 'return'
        ) {
          clearTimeout(result.value);
        }
      });
      timers.mockRestore();
    }
  }
}
