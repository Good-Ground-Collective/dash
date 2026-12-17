import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CheckFailedError } from '#src/__tests__/support/failing-checks/check-failed-error.js';
import { RedirectScenario } from '#src/__tests__/support/redirect-scenario/redirect-scenario.js';
import { ClaudeSettingsConfig } from '#src/config/claude-settings-config.js';
import { DashToolNames } from '#src/services/dash-tool-call/dash-tool-names.js';
import { SessionStartNote } from '#src/services/session-start-note/session-start-note.js';

let scenario: RedirectScenario;

beforeEach(async () => {
  scenario = new RedirectScenario();
  await scenario.setUp();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await scenario.remove();
});

class Note {
  /** The note's text, one entry per line, or `undefined` when nothing is printed. */
  static async lines(source = 'startup'): Promise<string[] | undefined> {
    const output = await Note.output({
      stdin: scenario.sessionStartStdin(source),
    });

    return output?.hookSpecificOutput.additionalContext.split('\n');
  }

  static output(
    props: {
      harness?: 'claude-code' | 'codex';
      command?: string;
      stdin?: string;
      settings?: ClaudeSettingsConfig;
    } = {},
  ) {
    return new SessionStartNote({
      config: scenario.hooksConfig,
      settings: props.settings ?? scenario.settings(),
      log: scenario.log,
    }).output({
      command: props.command ?? 'session-start',
      harness: props.harness ?? 'claude-code',
      stdin: props.stdin ?? scenario.sessionStartStdin('startup'),
    });
  }
}

describe('SessionStartNote for a Claude Code session', () => {
  it.each([['startup'], ['resume'], ['clear'], ['compact']])(
    'gives the Dash note on %s',
    async (source) => {
      const [first] = (await Note.lines(source)) ?? [];

      expect(first).toContain(
        `If the Dash tools are available, ${DashToolNames.ASK_HUMAN}`,
      );
      expect(first).toContain(DashToolNames.GET_ANSWER);
    },
  );

  it('says when to ask in Dash by the redirect rule, and keeps the terminal dialog for the rest', async () => {
    const [first] = (await Note.lines()) ?? [];

    expect(first).toContain(
      'while a mission is running, in an orchestrator session, or while the owner is away',
    );
    expect(first).toContain(
      'In any other session the terminal question dialog is the right place.',
    );
  });

  it('names no Dash tool but ask_human and get_answer, and adds one line only', async () => {
    const lines = (await Note.lines()) ?? [];

    expect(lines.join('\n').match(/mcp__\S+/g)).toEqual([
      DashToolNames.ASK_HUMAN,
      DashToolNames.GET_ANSWER,
    ]);
    expect(lines).toHaveLength(1);
  });

  it('prints the note as a SessionStart context', async () => {
    expect((await Note.output())?.hookSpecificOutput.hookEventName).toBe(
      'SessionStart',
    );
  });

  it('still gives the note when the payload cannot be read', async () => {
    const output = await Note.output({ stdin: 'not json' });

    expect(output?.hookSpecificOutput.hookEventName).toBe('SessionStart');
  });
});

describe('SessionStartNote with the flight-rules plugin', () => {
  it('adds one line about flight-rules when that plugin is enabled', async () => {
    await scenario.writeSettings('user', {
      enabledPlugins: { 'flight-rules@market': true },
    });

    const lines = (await Note.lines()) ?? [];

    expect(lines).toHaveLength(2);
    expect(lines[1]).toBe(
      `The flight-rules plugin is enabled, so this includes its missions: if the Dash tools are available, ask a mission's questions with ${DashToolNames.ASK_HUMAN} as they come up.`,
    );
  });

  it('gives the note without the flight-rules line, and logs, when a settings file cannot be read', async () => {
    await scenario.writeSettings('user', {
      enabledPlugins: { 'flight-rules@market': true },
    });
    await scenario.writeSettingsText('local', 'oops');

    expect(await Note.lines()).toHaveLength(1);
    expect(scenario.log.failures.map(({ event }) => event)).toEqual([
      'enabled-plugins',
    ]);
  });
});

describe('SessionStartNote when it is not to be printed', () => {
  it('prints nothing for Codex or for any other event', async () => {
    expect(await Note.output({ harness: 'codex' })).toBeUndefined();
    expect(await Note.output({ command: 'stop' })).toBeUndefined();
  });

  it('prints no note and logs one failure when the note cannot be built', async () => {
    const settings = new ClaudeSettingsConfig({ userDirectory: '/scratch' });
    vi.spyOn(settings, 'files').mockThrow(
      new CheckFailedError('settings cannot be listed'),
    );

    const output = await Note.output({ settings });

    expect(output).toBeUndefined();
    expect(scenario.log.failures.map(({ event }) => event)).toEqual([
      'session-start-note',
    ]);
  });
});
