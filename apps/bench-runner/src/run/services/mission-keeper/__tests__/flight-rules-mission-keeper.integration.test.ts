import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  fixedNow,
  sampleMission,
} from '#src/protocol/__tests__/support/start-lines.ts';
import { ChatLines } from '#src/run/services/chat-session/__tests__/support/chat-lines.ts';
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
