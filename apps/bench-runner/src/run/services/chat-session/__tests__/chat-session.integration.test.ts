import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sampleMission } from '#src/protocol/__tests__/support/start-lines.ts';
import { runnerConfig } from '#src/run/definitions/config/runner-config.ts';
import { TrackedChatSettings } from '#src/run/services/chat-settings/tracked-chat-settings.ts';
import { AsyncChatInputQueue } from '#src/run/services/chat-input-queue/async-chat-input-queue.ts';
import { AgentChatMessageTranslator } from '#src/run/services/chat-message-translator/agent-chat-message-translator.ts';
import { AgentChatSession } from '#src/run/services/chat-session/agent-chat-session.ts';
import { FlightRulesMissionKeeper } from '#src/run/services/mission-keeper/flight-rules-mission-keeper.ts';
import { ScriptedMissionStatus } from '#src/run/services/mission-keeper/__tests__/support/scripted-mission-status.ts';
import { RunAbort } from '#src/run/services/run-abort/run-abort.ts';
import { SdkFixtures } from '#src/run/services/sdk-message-translator/__tests__/support/sdk-fixtures.ts';
import { BenchTaskPrompt } from '#src/run/services/task-prompt/bench-task-prompt.ts';
import { ScriptedQuery } from '#src/run/services/task-run/__tests__/support/scripted-query.ts';
import { ChatLines } from '#src/run/services/chat-session/__tests__/support/chat-lines.ts';
import { TaskHarness } from '#src/run/services/task-run/__tests__/support/task-harness.ts';

const fixtures = new SdkFixtures();
const chat = new ChatLines();

/** A mission chat session on a real input queue and keeper, with a scripted query and status. */
class MissionChat {
  readonly diagnostics: string[] = [];
  readonly queue = new AsyncChatInputQueue();
  readonly query = new ScriptedQuery({
    steps: [
      { awaitMessage: true },
      { yield: fixtures.success({ result: 'one' }) },
      { awaitMessage: true },
      { awaitInputEnd: true },
    ],
  });
  readonly keeper = new FlightRulesMissionKeeper({
    mission: sampleMission,
    cwd: '/work/task-1',
    commands: new ScriptedMissionStatus({ readings: [{}] }),
    queue: this.queue,
    prompts: new BenchTaskPrompt(),
    writer: { diagnostic: (text) => this.diagnostics.push(text) },
    statusTimeoutMs: 30_000,
    statusMaxBytes: 4 * 1024 * 1024,
    minDelayMs: 60_000,
    maxDelayMs: 15 * 60_000,
    stopLimitMs: 30 * 60_000,
  });
  readonly session = new AgentChatSession({
    writer: {
      write: () => undefined,
      diagnostic: (text) => this.diagnostics.push(text),
    },
    translator: new AgentChatMessageTranslator({
      textLimitBytes: runnerConfig.textLimitBytes,
      toolInputLimitBytes: runnerConfig.toolInputLimitBytes,
      lineLimitBytes: runnerConfig.stdoutLineLimitBytes,
      errorLimitBytes: runnerConfig.turnErrorLimitBytes,
      errorLimitCount: runnerConfig.turnErrorLimitCount,
    }),
    queue: this.queue,
    settings: new TrackedChatSettings({
      start: {},
      writer: { diagnostic: () => undefined },
      timeoutMs: runnerConfig.chatSettingsTimeoutMs,
    }),
    mission: this.keeper,
    stepMessages: { askWhileIdle: () => undefined },
    deltaIntervalMs: runnerConfig.textDeltaIntervalMs,
    idleTimeoutMs: 1000,
    first: { text: 'Drive the mission', images: [] },
  });

  drive() {
    return this.session.drive({
      query: this.query.query({ prompt: this.session.prompt(), options: {} }),
      observe: () => null,
      abort: new RunAbort(),
    });
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('AgentChatSession mission holds', () => {
  it('sends no continuation while paused, and one at once when it resumes', async () => {
    const chatOfMission = new MissionChat();
    const { query, keeper, queue } = chatOfMission;
    const done = chatOfMission.drive();
    await vi.advanceTimersByTimeAsync(0);

    keeper.pause();
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(query.userMessages).toHaveLength(1);
    keeper.resume();
    await vi.advanceTimersByTimeAsync(0);

    expect(query.userMessages).toHaveLength(2);
    expect(query.userMessages[1]?.origin).toEqual({
      kind: 'auto-continuation',
    });
    queue.close();
    await done;
  });

  it('reports a mission check that fails and keeps the session open', async () => {
    const chatOfMission = new MissionChat();
    const { keeper, queue, diagnostics } = chatOfMission;
    vi.spyOn(keeper, 'turnEnded').mockRejectedValue(new Error('boom'));
    const done = chatOfMission.drive();

    await vi.advanceTimersByTimeAsync(0);

    expect(diagnostics).toEqual(['Mission status check failed: Error: boom']);
    expect(queue.push({ text: 'Still there?', images: [] })).toBe(true);
    queue.close();
    await done;
  });
});

describe('AgentChatSession idle ask at a turn end', () => {
  it('asks only once no queued message is left to start the next turn', async () => {
    const { query, harness } = TaskHarness.create([
      { awaitMessage: true },
      { awaitRelease: true },
      { yield: fixtures.success({ result: 'one' }) },
      { awaitMessage: true },
      { yield: fixtures.success({ result: 'two' }) },
      { awaitInputEnd: true },
    ]);
    harness.send(chat.start({ idleTimeoutMs: 1000 }));
    const done = harness.run();
    await harness.untilLines(1);
    harness.sendMessage('second', [], 'm-2');
    await harness.untilLines(2);
    query.release();
    await harness.untilLines(5);

    await vi.advanceTimersByTimeAsync(1000);

    expect(await done).toBe(0);
    expect(harness.lineTypes).toEqual([
      'ready',
      'message.ack',
      'turn.end',
      'turn.end',
      'messages.wanted',
      'idle',
    ]);
  });
});
