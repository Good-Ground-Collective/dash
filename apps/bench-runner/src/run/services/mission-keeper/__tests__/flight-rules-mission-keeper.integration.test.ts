import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  fixedNow,
  sampleMission,
} from '#src/protocol/__tests__/support/start-lines.ts';
import { ChatLines } from '#src/run/services/chat-session/__tests__/support/chat-lines.ts';
import { KeeperHarness } from '#src/run/services/mission-keeper/__tests__/support/keeper-harness.ts';
import { ScriptedMissionStatus } from '#src/run/services/mission-keeper/__tests__/support/scripted-mission-status.ts';
import type { StatusReading } from '#src/run/services/mission-keeper/__tests__/support/scripted-mission-status.ts';
import { SdkFixtures } from '#src/run/services/sdk-message-translator/__tests__/support/sdk-fixtures.ts';
import { ScriptedQuery } from '#src/run/services/task-run/__tests__/support/scripted-query.ts';
import type { ScriptStep } from '#src/run/services/task-run/__tests__/support/scripted-query.ts';
import { TaskHarness } from '#src/run/services/task-run/__tests__/support/task-harness.ts';

const fixtures = new SdkFixtures();
const chat = new ChatLines();
const run = { runId: 'run-1' };

class MissionRun {
  of(steps: ScriptStep[], readings: StatusReading[]) {
    const query = new ScriptedQuery({ steps });
    const commands = new ScriptedMissionStatus({ readings });
    const harness = new TaskHarness({ query, commands });
    return { query, commands, harness };
  }
}

const missions = new MissionRun();

/** A keeper whose mission was just stopped, with the stop message read. */
class StoppedMission {
  async of(readings: StatusReading[]): Promise<KeeperHarness> {
    const harness = new KeeperHarness({ readings });
    harness.keeper.stop();
    await harness.read();
    return harness;
  }
}

const stopped = new StoppedMission();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(new Date(fixedNow));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('a mission chat run to its end', () => {
  it('never idles out, sends the mission back to work and ends done when it is complete', async () => {
    const { query, harness } = missions.of(
      [
        { awaitMessage: true },
        { yield: fixtures.success({ result: 'one' }) },
        { awaitMessage: true },
        {
          yield: fixtures.assistant({
            content: [{ type: 'text', text: 'On it' }],
          }),
        },
        { yield: fixtures.success({ result: 'two' }) },
        { awaitInputEnd: true },
      ],
      [{ run }, { complete: true, run }],
    );
    harness.send(chat.start({ idleTimeoutMs: 1000, mission: sampleMission }));
    const done = harness.run();
    await harness.untilLines(3);

    await vi.advanceTimersByTimeAsync(59_999);
    expect(query.userMessages).toHaveLength(1);
    expect(harness.lineTypes).not.toContain('turn.start');
    await vi.advanceTimersByTimeAsync(1);

    expect(await done).toBe(0);
    expect(query.userMessages.at(-1)).toMatchObject({
      origin: { kind: 'auto-continuation' },
      message: {
        content: [
          {
            type: 'text',
            text: expect.stringContaining('Continue the mission'),
          },
        ],
      },
    });
    expect(harness.lineTypes).toEqual([
      'ready',
      'turn.end',
      'messages.wanted',
      'turn.start',
      'text',
      'turn.end',
      'messages.wanted',
      'result',
    ]);
    expect(harness.result).toMatchObject({
      outcome: 'done',
      sessionId: 'session-1',
      costUsd: 0.25,
      numTurns: 6,
      errors: [],
    });
  });
});

describe('a mission chat on resume, beside a plain chat', () => {
  it('reads the status when a session resumes with no message, and ends on a complete mission', async () => {
    const { commands, harness } = missions.of(
      [{ awaitInputEnd: true }],
      [{ complete: true }],
    );
    harness.send(
      chat.start({
        mission: sampleMission,
        resumeSessionId: 'session-1',
      }),
    );

    expect(await harness.run()).toBe(0);
    expect(commands.calls).toHaveLength(1);
    expect(harness.result).toMatchObject({
      outcome: 'done',
      sessionId: 'session-1',
    });
  });

  it('reads no mission status for a plain chat', async () => {
    const { commands, harness } = missions.of(
      [
        { awaitMessage: true },
        { yield: fixtures.success({ result: 'one' }) },
        { awaitInputEnd: true },
      ],
      [{}],
    );
    harness.send(chat.start({ idleTimeoutMs: 1000 }));
    const done = harness.run();
    await harness.untilLines(3);
    await vi.advanceTimersByTimeAsync(1000);

    expect(await done).toBe(0);
    expect(commands.calls).toEqual([]);
    expect(harness.lineTypes).toEqual(chat.idledAfterOneTurn);
  });
});

describe('a stopped mission', () => {
  it('pushes the stop message with priority next, once', async () => {
    const harness = new KeeperHarness({ readings: [{}] });

    harness.keeper.stop();
    harness.keeper.stop();

    expect(await harness.read()).toMatchObject({
      priority: 'next',
      message: {
        content: [
          {
            type: 'text',
            text: 'The owner stopped this mission from Dash. Follow the orchestrate exit step.',
          },
        ],
      },
    });
    expect(await harness.unread()).toBe(0);
  });

  it('ends at the turn end that shows no run, even one never seen', async () => {
    const harness = await stopped.of([{}]);

    expect(await harness.turn()).toBe('end');
  });

  it('sends no continuation, and takes no pause or resume', async () => {
    const harness = await stopped.of([{ run }]);
    await harness.turn();

    harness.keeper.pause();
    harness.keeper.resume();

    expect(await harness.continuesAfter(15)).toBe(false);
  });

  it('waits for background tasks, and closes once a later look finds none', async () => {
    const harness = await stopped.of([{}]);
    harness.backgroundTasks([{}]);

    expect(await harness.turn()).toBe('wait');
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(await harness.stopEnd()).toBeNull();
    harness.backgroundTasks([]);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(await harness.stopEnd()).toBe('exited');
  });

  it('does not end while the stop message is still unread', async () => {
    const harness = new KeeperHarness({ readings: [{}] });
    harness.keeper.stop();

    expect(await harness.keeper.turnEnded()).toBe('wait');
  });

  it('is overdue after 30 minutes with the run still there', async () => {
    const harness = await stopped.of([{ run }]);
    await harness.turn();

    await vi.advanceTimersByTimeAsync(30 * 60_000 - 1);
    expect(await harness.stopEnd()).toBeNull();
    await vi.advanceTimersByTimeAsync(1);

    expect(await harness.stopEnd()).toBe('overdue');
  });
});
