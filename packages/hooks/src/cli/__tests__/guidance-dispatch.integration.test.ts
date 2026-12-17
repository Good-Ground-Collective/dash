import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { AskScenario } from '#src/__tests__/support/ask-scenario/ask-scenario.js';
import { RedirectScenario } from '#src/__tests__/support/redirect-scenario/redirect-scenario.js';

let scenario: RedirectScenario;

beforeEach(async () => {
  scenario = new RedirectScenario();
  await scenario.setUp();
});

afterEach(async () => {
  await scenario.remove();
});

const noteSchema = z.object({
  hookSpecificOutput: z.object({
    hookEventName: z.literal('SessionStart'),
    additionalContext: z.string(),
  }),
});

class StartHook {
  static async run(source = 'startup', harness?: 'claude-code' | 'codex') {
    return scenario.runHook({
      command: 'session-start',
      harness: harness ?? 'claude-code',
      stdin: scenario.sessionStartStdin(source),
    });
  }

  /** The note's lines, one entry per line. */
  static lines(stdout: string): string[] {
    return noteSchema
      .parse(JSON.parse(stdout))
      .hookSpecificOutput.additionalContext.split('\n');
  }

  static async heartbeats() {
    return scenario.state.heartbeats(AskScenario.SESSION);
  }
}

describe('dash-hooks session-start note', () => {
  it.each([['startup'], ['resume'], ['clear'], ['compact']])(
    'prints the note and writes the heartbeat on %s',
    async (source) => {
      const result = await StartHook.run(source);

      expect(result.code).toBe(0);
      expect(StartHook.lines(result.stdout)[0]).toContain(
        'If the Dash tools are available',
      );
      expect(await StartHook.heartbeats()).toHaveLength(1);
    },
  );

  it('adds the flight-rules line when the plugin is enabled in the project’s settings', async () => {
    await scenario.writeSettings('project', {
      enabledPlugins: { 'flight-rules@market': true },
    });

    const result = await StartHook.run();

    expect(StartHook.lines(result.stdout)).toHaveLength(2);
  });

  it('prints nothing for Codex, and still writes the heartbeat', async () => {
    const result = await StartHook.run('startup', 'codex');

    expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
    expect(await StartHook.heartbeats()).toHaveLength(1);
  });
});

describe('dash-hooks session-start note when something fails', () => {
  it('prints the note without the flight-rules line, logs, and writes the heartbeat when a settings file is damaged', async () => {
    await scenario.writeSettings('user', {
      enabledPlugins: { 'flight-rules@market': true },
    });
    await scenario.writeSettingsText('local', 'oops');

    const result = await StartHook.run();

    expect(StartHook.lines(result.stdout)).toHaveLength(1);
    expect(await scenario.state.log()).toMatch(/ enabled-plugins pid=\d+ /);
    expect(await StartHook.heartbeats()).toHaveLength(1);
  });

  it('still prints the note when the heartbeat cannot be written', async () => {
    await mkdir(path.dirname(scenario.state.config.outboxDirectory), {
      recursive: true,
    });
    await writeFile(scenario.state.config.outboxDirectory, 'not a folder');

    const result = await StartHook.run();

    expect(result.code).toBe(0);
    expect(StartHook.lines(result.stdout)).toHaveLength(1);
    expect(await readFile(scenario.state.config.logPath, 'utf8')).toContain(
      ' session-start pid=',
    );
  });
});
