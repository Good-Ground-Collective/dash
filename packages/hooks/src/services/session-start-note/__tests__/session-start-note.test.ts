import { mkdir } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ClaudeCodeFixtures } from '#src/__tests__/support/claude-code-fixtures/claude-code-fixtures.js';
import { AskScenario } from '#src/__tests__/support/ask-scenario/ask-scenario.js';
import { CheckFailedError } from '#src/__tests__/support/failing-checks/check-failed-error.js';
import { MissionNotes } from '#src/__tests__/support/mission-notes/mission-notes.js';
import { RedirectScenario } from '#src/__tests__/support/redirect-scenario/redirect-scenario.js';
import { ClaudeSettingsConfig } from '#src/config/claude-settings-config.js';
import { MissionMemoryNote } from '#src/services/mission-memory/mission-memory-note.js';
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

const recorded = ['startup', 'resume', 'compact'] as const;

class Mission {
  /**
   * The context of a `SessionStart` for the scratch session, whose mission notes are the ones given
   * when there are any.
   */
  static async context(props: {
    source: string;
    notes?: Parameters<typeof MissionNotes.install>[0]['notes'];
  }): Promise<string> {
    await scenario.startMission();
    if (props.notes !== undefined) {
      await MissionNotes.install({
        directory: scenario.hooksConfig.missionMemoryDirectory,
        notes: props.notes,
      });
    }

    const output = await Note.output({
      stdin: Mission.stdin(props.source),
    });

    return output?.hookSpecificOutput.additionalContext ?? '';
  }

  private static stdin(source: string): string {
    return source === 'startup'
      ? scenario.sessionStartStdin(source)
      : JSON.stringify(
          ClaudeCodeFixtures.payload(`session-start/${source}.json`, {
            cwd: scenario.workspace,
            session_id: AskScenario.SESSION,
          }),
        );
  }
}

describe('SessionStartNote for a session that runs a mission', () => {
  it.each(recorded)(
    'adds the handoff, decisions, problems and observations on %s',
    async (source) => {
      const context = await Mission.context({
        source,
        notes: [
          MissionNotes.observation(),
          MissionNotes.problem(),
          MissionNotes.decision(),
          MissionNotes.handoff(),
        ],
      });

      expect(
        [...context.matchAll(/^(\w+) by /gm)].map(([, kind]) => kind),
      ).toEqual(['handoff', 'decision', 'problem', 'observation']);
      expect(context).toContain('> whereThingsStand: Half done.');
      expect(context).toContain('> question: Which store?');
      expect(context).toContain('> whatBroke: The relay stalls.');
      expect(context).toContain(': > The relay keeps running. (useful when');
    },
  );

  it('keeps the Dash tool note first and puts the mission notes after a blank line', async () => {
    const context = await Mission.context({
      source: 'startup',
      notes: [MissionNotes.handoff()],
    });

    expect(context.split('\n')[0]).toContain(DashToolNames.ASK_HUMAN);
    expect(context).toContain('\n\nMission memory for epic');
  });
});

describe('SessionStartNote for a session whose mission notes are missing or too many', () => {
  it('says the notes are not loaded yet when the bench has not fetched a copy', async () => {
    await mkdir(scenario.hooksConfig.missionMemoryDirectory, {
      recursive: true,
    });

    const context = await Mission.context({ source: 'startup' });

    expect(context).toContain(
      'The notes kept for epic acme/widgets#978 are not loaded yet. The recall tool returns them once the bench has fetched them.',
    );
  });

  it('says notes need the bench daemon when there is no mission-memory folder', async () => {
    const context = await Mission.context({ source: 'startup' });

    expect(context).toContain('Mission notes need the bench daemon');
  });

  it('adds no mission-memory text to a session with no mission', async () => {
    await MissionNotes.install({
      directory: scenario.hooksConfig.missionMemoryDirectory,
      notes: [MissionNotes.handoff()],
    });

    const lines = await Note.lines();

    expect(lines).toHaveLength(1);
  });

  it('stays within 9,500 characters with a large set', async () => {
    const notes = Array.from({ length: 200 }, (_, index) =>
      MissionNotes.observation({
        note: `Observation ${index} ${'x'.repeat(200)}`,
      }),
    );

    const context = await Mission.context({
      source: 'startup',
      notes: [MissionNotes.handoff(), ...notes],
    });

    expect(context.length).toBeLessThanOrEqual(MissionMemoryNote.CONTEXT_LIMIT);
    expect(context).toMatch(
      /\d+ notes are not shown\. The recall tool returns every note\.$/,
    );
  });

  it('still gives the tool note, and logs, when the mission notes cannot be read', async () => {
    const output = await new SessionStartNote({
      config: scenario.hooksConfig,
      settings: scenario.settings(),
      log: scenario.log,
      missionNotes: {
        find: () => Promise.reject(new CheckFailedError('copy cannot be read')),
      },
    }).output({
      command: 'session-start',
      harness: 'claude-code',
      stdin: scenario.sessionStartStdin('startup'),
    });

    expect(
      output?.hookSpecificOutput.additionalContext.split('\n'),
    ).toHaveLength(1);
    expect(scenario.log.failures.map(({ event }) => event)).toEqual([
      'session-start-note',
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
