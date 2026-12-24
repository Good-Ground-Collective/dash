import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  fixedNow,
  sampleMission,
} from '#src/protocol/__tests__/support/start-lines.ts';
import { ChatLines } from '#src/run/services/chat-session/__tests__/support/chat-lines.ts';
import { RecordingMissionCommands } from '#src/run/services/mission-controls/__tests__/support/recording-mission-commands.ts';
import { SdkFixtures } from '#src/run/services/sdk-message-translator/__tests__/support/sdk-fixtures.ts';
import { ScriptedQuery } from '#src/run/services/task-run/__tests__/support/scripted-query.ts';
import type { ScriptStep } from '#src/run/services/task-run/__tests__/support/scripted-query.ts';
import { TaskHarness } from '#src/run/services/task-run/__tests__/support/task-harness.ts';

const fixtures = new SdkFixtures();
const chat = new ChatLines();

class MissionRun {
  of(steps: ScriptStep[], commands = new RecordingMissionCommands()) {
    const query = new ScriptedQuery({ steps });
    const harness = new TaskHarness({ query, commands });
    harness.send(chat.start({ mission: sampleMission, idleTimeoutMs: 1000 }));
    return { query, commands, harness, done: harness.run() };
  }
}

const missions = new MissionRun();

const oneTurnThenInput: ScriptStep[] = [
  { awaitMessage: true },
  { yield: fixtures.init({}) },
  { yield: fixtures.success({ result: 'one' }) },
  { awaitMessage: true },
  { yield: fixtures.success({ result: 'two' }) },
  { awaitInputEnd: true },
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(new Date(fixedNow));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('a pause and a resume line', () => {
  it('holds the mission with no continuation, then continues it at once', async () => {
    const { query, commands, harness } = missions.of(oneTurnThenInput);
    await harness.untilLines(4);

    harness.send('{"type":"pause"}');
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(query.userMessages).toHaveLength(1);
    harness.send('{"type":"resume"}');
    await vi.advanceTimersByTimeAsync(0);

    expect(query.userMessages.at(-1)).toMatchObject({
      origin: { kind: 'auto-continuation' },
    });
    expect(commands.controls).toEqual([
      ['mission', 'hold', 'epic', '1197', '--by', 'dash'],
      ['mission', 'unhold', 'epic', '1197'],
    ]);
  });
});

describe('a stop line', () => {
  it('stops with the reported session, sends the stop message and ends done', async () => {
    const { query, commands, harness, done } = missions.of(oneTurnThenInput);
    await harness.untilLines(4);

    harness.send('{"type":"stop"}');
    await vi.advanceTimersByTimeAsync(0);

    expect(await done).toBe(0);
    expect(commands.controls).toEqual([
      ['mission', 'stop', 'epic', '1197', '--session', 'session-1'],
    ]);
    expect(query.userMessages.at(-1)).toMatchObject({ priority: 'next' });
    expect(harness.result.outcome).toBe('done');
  });

  it('ends done after 30 minutes when the exit step hangs', async () => {
    const { harness, done } = missions.of([
      { awaitMessage: true },
      { yield: fixtures.success({ result: 'one' }) },
      { awaitMessage: true },
      { hang: true },
    ]);
    await harness.untilLines(3);

    harness.send('{"type":"stop"}');
    await vi.advanceTimersByTimeAsync(30 * 60_000);

    expect(await done).toBe(0);
    expect(harness.result.outcome).toBe('done');
  });
});

describe('a control line outside a mission chat', () => {
  it.each(['pause', 'resume', 'stop'])(
    'ignores %s in a plain chat with a note',
    async (type) => {
      const query = new ScriptedQuery({
        steps: [{ awaitMessage: true }, { awaitInputEnd: true }],
      });
      const commands = new RecordingMissionCommands();
      const harness = new TaskHarness({ query, commands });
      harness.send(chat.start({ idleTimeoutMs: 1000 }));
      const done = harness.run();

      harness.send(JSON.stringify({ type }));
      await harness.untilStderr('needs a mission chat');

      expect(harness.stderrText).toContain(
        `Ignored stdin line: ${type} needs a mission chat`,
      );
      expect(commands.calls).toEqual([]);
      harness.send('{"type":"cancel","reason":"owner"}');
      await done;
    },
  );
});
