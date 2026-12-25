import { describe, expect, it } from 'vitest';

import { sampleMission } from '#src/protocol/__tests__/support/start-lines.ts';
import { FlightRulesMissionControls } from '#src/run/services/mission-controls/flight-rules-mission-controls.ts';
import { RecordingMissionCommands } from '#src/run/services/mission-controls/__tests__/support/recording-mission-commands.ts';

class Controls {
  of(props: {
    failing?: ('hold' | 'unhold' | 'stop')[];
    sessionId?: string;
    held?: boolean;
    pauseThrows?: boolean;
    stopReturns?: Promise<void>;
  }) {
    const commands = new RecordingMissionCommands({
      failing: props.failing ?? [],
      held: props.held ?? false,
      stopReturns: props.stopReturns,
    });
    const asked: string[] = [];
    const diagnostics: string[] = [];
    const controls = new FlightRulesMissionControls({
      mission: sampleMission,
      cwd: '/work/task-1',
      commands,
      keeper: {
        pause: () => {
          if (props.pauseThrows === true) {
            throw new Error('keeper gone');
          }
          asked.push('pause');
        },
        resume: (releasedHold) =>
          asked.push(`resume, released ${String(releasedHold)}`),
        stopRequested: () => asked.push('stopRequested'),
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
    expect(asked).toEqual([
      'pause',
      'resume, released true',
      'stopRequested',
      'stop',
    ]);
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

    expect(asked).toEqual(['stopRequested', 'stop']);
    expect(diagnostics).toEqual([
      'Mission stop failed: Error: flight-rules stop refused',
    ]);
  });

  it('reports a control that throws, and still carries out the next', async () => {
    const { commands, controls, asked, diagnostics } = missions.of({
      pauseThrows: true,
    });

    await controls.pause();
    await controls.stop();

    expect(commands.controls.at(-1)).toEqual([
      'mission',
      'stop',
      'epic',
      '1197',
    ]);
    expect(asked).toEqual(['stopRequested', 'stop']);
    expect(diagnostics).toEqual(['Mission control failed: Error: keeper gone']);
  });
});

describe('FlightRulesMissionControls after a stop', () => {
  it.each([
    { stop: 'succeeded', failing: [] },
    { stop: 'failed', failing: ['stop' as const] },
  ])('holds and releases nothing once the stop $stop', async ({ failing }) => {
    const { commands, controls, asked, diagnostics } = missions.of({ failing });
    await controls.stop();
    diagnostics.length = 0;

    await controls.pause();
    await controls.resume();

    expect(commands.controls).toEqual([['mission', 'stop', 'epic', '1197']]);
    expect(asked).toEqual(['stopRequested', 'stop']);
    expect(diagnostics).toEqual([
      'Ignored pause: the mission is stopping',
      'Ignored resume: the mission is stopping',
    ]);
  });

  it('holds and releases nothing asked while the stop is still running', async () => {
    const stopReturns = Promise.withResolvers<void>();
    const { commands, controls } = missions.of({
      stopReturns: stopReturns.promise,
    });

    const asked = [controls.stop(), controls.pause(), controls.resume()];
    stopReturns.resolve();
    await Promise.all(asked);

    expect(commands.controls).toEqual([['mission', 'stop', 'epic', '1197']]);
  });
});
