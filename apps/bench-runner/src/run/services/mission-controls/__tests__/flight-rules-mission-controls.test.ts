import { describe, expect, it } from 'vitest';

import { sampleMission } from '#src/protocol/__tests__/support/start-lines.ts';
import { FlightRulesMissionControls } from '#src/run/services/mission-controls/flight-rules-mission-controls.ts';
import { RecordingMissionCommands } from '#src/run/services/mission-controls/__tests__/support/recording-mission-commands.ts';

class Controls {
  of(props: { failing?: ('hold' | 'unhold' | 'stop')[]; sessionId?: string }) {
    const commands = new RecordingMissionCommands({
      failing: props.failing ?? [],
    });
    const asked: string[] = [];
    const diagnostics: string[] = [];
    const controls = new FlightRulesMissionControls({
      mission: sampleMission,
      cwd: '/work/task-1',
      commands,
      keeper: {
        pause: () => asked.push('pause'),
        resume: () => asked.push('resume'),
        stop: () => asked.push('stop'),
      },
      writer: { diagnostic: (text) => diagnostics.push(text) },
      sessionId: () => props.sessionId,
      commandTimeoutMs: 30_000,
    });
    return { commands, controls, asked, diagnostics };
  }
}

const missions = new Controls();

describe('FlightRulesMissionControls commands', () => {
  it('holds, releases and stops the run in the task folder, in the order asked', async () => {
    const { commands, controls, asked } = missions.of({
      sessionId: 'session-1',
    });

    void controls.pause();
    void controls.resume();
    await controls.stop();

    expect(commands.calls).toEqual(
      [
        ['mission', 'hold', 'epic', '1197', '--by', 'dash'],
        ['mission', 'unhold', 'epic', '1197'],
        ['mission', 'stop', 'epic', '1197', '--session', 'session-1'],
      ].map((args) => ({ args, cwd: '/work/task-1' })),
    );
    expect(asked).toEqual(['pause', 'resume', 'stop']);
  });

  it('stops without a session flag before any session is known', async () => {
    const { commands, controls } = missions.of({});

    await controls.stop();

    expect(commands.controls).toEqual([['mission', 'stop', 'epic', '1197']]);
  });
});

describe('FlightRulesMissionControls failures', () => {
  it('stays unpaused when the hold fails, and reports it', async () => {
    const { controls, asked, diagnostics } = missions.of({ failing: ['hold'] });

    await controls.pause();

    expect(asked).toEqual([]);
    expect(diagnostics).toEqual([
      'Mission hold failed: Error: flight-rules hold refused',
    ]);
  });

  it('stays paused when the release fails', async () => {
    const { controls, asked } = missions.of({ failing: ['unhold'] });

    await controls.resume();

    expect(asked).toEqual([]);
  });

  it('still sends the mission to its exit step when the stop command fails', async () => {
    const { controls, asked, diagnostics } = missions.of({ failing: ['stop'] });

    await controls.stop();

    expect(asked).toEqual(['stop']);
    expect(diagnostics).toEqual([
      'Mission stop failed: Error: flight-rules stop refused',
    ]);
  });
});
