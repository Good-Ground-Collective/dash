import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AskScenario } from '#src/__tests__/support/ask-scenario/ask-scenario.js';
import { CheckFailedError } from '#src/__tests__/support/failing-checks/check-failed-error.js';
import { MissionNotes } from '#src/__tests__/support/mission-notes/mission-notes.js';
import { RedirectScenario } from '#src/__tests__/support/redirect-scenario/redirect-scenario.js';
import type { MissionNotesLookup } from '#src/services/mission-memory/mission-notes-lookup.js';
import type { SessionMissionNotes } from '#src/services/mission-memory/session-mission-notes.js';
import { MissionStartNote } from '#src/services/mission-start-note/mission-start-note.js';

let scenario: RedirectScenario;

beforeEach(async () => {
  scenario = new RedirectScenario();
  await scenario.setUp();
});

afterEach(async () => {
  await scenario.remove();
});

/** Answers each look with the next of `lookups`, the last one for every look after them. */
class ScriptedNotes implements SessionMissionNotes {
  looks = 0;
  private readonly lookups: readonly MissionNotesLookup[];

  constructor(lookups: readonly MissionNotesLookup[]) {
    this.lookups = lookups;
  }

  find(): Promise<MissionNotesLookup> {
    const lookup = this.lookups[Math.min(this.looks, this.lookups.length - 1)];

    this.looks += 1;

    return lookup === undefined
      ? Promise.reject(new CheckFailedError('copy cannot be read'))
      : Promise.resolve(lookup);
  }
}

class Start {
  static output(notes: SessionMissionNotes, waitMs: number) {
    return new MissionStartNote({
      config: scenario.hooksConfig,
      log: scenario.log,
      missionNotes: notes,
      waitMs,
    }).output({
      command: 'mission-memory',
      harness: 'claude-code',
      stdin: JSON.stringify({
        session_id: AskScenario.SESSION,
        cwd: scenario.workspace,
        hook_event_name: 'PostToolUse',
        tool_name: 'Bash',
        tool_input: { command: 'flight-rules mission start epic 978' },
        tool_response: { stdout: '' },
      }),
    });
  }
}

describe('MissionStartNote waiting for the copy', () => {
  it('keeps waiting while the copy is not fetched yet, then prints the notes it finds', async () => {
    const notYet: MissionNotesLookup = {
      status: 'not-fetched-yet',
      scope: MissionNotes.SCOPE,
    };
    const notes = new ScriptedNotes([
      notYet,
      notYet,
      { status: 'found', copy: MissionNotes.copy([MissionNotes.handoff()]) },
    ]);

    const output = await Start.output(notes, 2_000);

    expect(notes.looks).toBe(3);
    expect(output?.hookSpecificOutput.additionalContext).toContain(
      '> whereThingsStand: Half done.',
    );
  });

  it('gives the not-loaded line when no copy comes within the wait', async () => {
    const notes = new ScriptedNotes([
      { status: 'not-fetched-yet', scope: MissionNotes.SCOPE },
    ]);

    const output = await Start.output(notes, 100);

    expect(output?.hookSpecificOutput.additionalContext).toContain(
      'are not loaded yet.',
    );
  });

  it('logs a failure to read the copy and adds nothing', async () => {
    const output = await Start.output(new ScriptedNotes([]), 100);

    expect(output).toBeUndefined();
    expect(scenario.log.failures.map(({ event }) => event)).toEqual([
      'mission-memory',
    ]);
  });
});
