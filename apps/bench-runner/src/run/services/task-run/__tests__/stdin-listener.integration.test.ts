import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  fixedNow,
  sampleMission,
} from '#src/protocol/__tests__/support/start-lines.ts';
import { ChatLines } from '#src/run/services/chat-session/__tests__/support/chat-lines.ts';
import { ScriptedMissionStatus } from '#src/run/services/mission-keeper/__tests__/support/scripted-mission-status.ts';
import {
  readingAhead,
  SettingsChat,
} from '#src/run/services/task-run/__tests__/support/settings-chat.ts';

const chat = new ChatLines();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(new Date(fixedNow));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('a message with settings', () => {
  it('is delivered and acknowledged only once the session has answered', async () => {
    const answer = Promise.withResolvers<void>();
    const run = new SettingsChat({ onSettings: () => answer.promise });
    await run.start(chat.start());
    run.query.release();
    await run.settle();

    run.send({ model: 'opus' });
    await run.settle();
    expect(run.query.settingsCalls).toEqual([{ model: 'opus' }]);
    expect(run.query.userMessages).toHaveLength(1);
    expect(run.harness.lineTypes).not.toContain('message.ack');

    answer.resolve();
    await run.settle();
    expect(run.query.userMessages).toHaveLength(2);
    expect(run.harness.lineTypes).toContain('message.ack');

    await run.finish();
  });

  it.each([
    ['refused', () => Promise.reject(new Error('no')), 'failed: Error: no'],
    ['not answered in time', SettingsChat.unanswered, 'waited 2000 ms'],
  ])(
    'is delivered with a diagnostic when the change is %s',
    async (_name, onSettings, diagnostic) => {
      const run = new SettingsChat({ onSettings });
      await run.start(chat.start());
      run.query.release();
      await run.settle();

      run.send({ model: 'opus' });
      await vi.advanceTimersByTimeAsync(2_000);

      expect(run.query.userMessages).toHaveLength(2);
      expect(run.harness.lineTypes).toContain('message.ack');
      expect(run.harness.stderrText).toContain(diagnostic);

      await run.finish();
    },
  );
});

describe('a session while a message’s settings are applied', () => {
  it('is cancelled at once behind several waiting messages, acknowledging none', async () => {
    const run = new SettingsChat({ onSettings: SettingsChat.unanswered });
    await run.start(chat.start());

    run.sendModels(['a', 'b', 'c', 'd', 'e']);
    run.harness.send('{"type":"cancel","reason":"owner"}');
    await run.settle();
    expect(run.harness.stderrText).toContain('Cancel requested: owner');

    await vi.advanceTimersByTimeAsync(2_100);
    await run.done;
    expect(run.harness.lineTypes).not.toContain('message.ack');
  });

  it('does not go idle', async () => {
    const run = new SettingsChat({ onSettings: SettingsChat.unanswered });
    await run.start(chat.start({ idleTimeoutMs: 500 }));

    run.send({ model: 'opus' });
    await run.settle();
    run.query.release();
    await vi.advanceTimersByTimeAsync(1_500);
    expect(run.harness.lineTypes).toEqual(['ready', 'turn.end']);

    await vi.advanceTimersByTimeAsync(2_000);
    await run.done;
    expect(run.harness.lineTypes).toEqual([
      'ready',
      'turn.end',
      'message.ack',
      'turn.end',
      'messages.wanted',
      'idle',
    ]);
  });

  it('still takes the message when its mission ends meanwhile', async () => {
    const run = new SettingsChat({
      onSettings: SettingsChat.unanswered,
      commands: new ScriptedMissionStatus({ readings: [{ complete: true }] }),
    });
    await run.start(chat.start({ mission: sampleMission }));

    run.send({ model: 'opus' });
    await run.settle();
    run.query.release();
    await vi.advanceTimersByTimeAsync(2_000);
    await run.done;

    expect(run.query.userMessages).toHaveLength(2);
    expect(run.harness.lineTypes).toContain('message.ack');
  });
});

describe('several messages waiting on their settings', () => {
  const models = ['a', 'b', 'c'];
  const acks = models.map((id) => chat.ack(id));

  it('share one limit, and are acknowledged in the order they came', async () => {
    const run = new SettingsChat({
      onSettings: SettingsChat.unanswered,
      steps: readingAhead,
    });
    await run.start(chat.start());

    run.sendModels(models);
    await vi.advanceTimersByTimeAsync(2_100);
    await run.settle();

    expect(
      run.harness.stdoutLines.filter((line) => line.includes('message.ack')),
    ).toEqual(acks);
    expect(run.query.settingsCalls).toEqual(models.map((model) => ({ model })));

    await run.finish();
  });

  it('are each read before the next one’s settings are asked for', async () => {
    const readBefore: number[] = [];
    const run: SettingsChat = new SettingsChat({
      onSettings: () => {
        readBefore.push(run.query.userMessages.length);
        return Promise.resolve();
      },
      steps: readingAhead,
    });
    await run.start(chat.start());

    run.sendModels(models);
    await run.settle();

    expect(readBefore).toEqual([1, 2, 3]);

    await run.finish();
  });
});

describe('what follows several messages waiting on their settings', () => {
  const models = ['a', 'b', 'c'];

  it('are acknowledged before messages.done releases the held step', async () => {
    const run = new SettingsChat({
      onSettings: SettingsChat.unanswered,
      steps: readingAhead,
    });
    await run.start(chat.start());
    let released = false;
    const hook = run.query.calls[0]?.options.hooks?.PostToolUse?.[0]?.hooks[0];
    const step = {
      hook_event_name: 'PostToolUse',
      session_id: 'session-1',
      transcript_path: '/work/transcript.jsonl',
      cwd: '/work/task-1',
      tool_name: 'Read',
      tool_input: {},
      tool_response: {},
      tool_use_id: 'toolu_1',
    } as const;
    void hook?.(step, 'toolu_1', {
      signal: new AbortController().signal,
    }).then(() => {
      released = true;
    });
    await run.settle();

    run.sendModels(models);
    run.harness.send('{"type":"messages.done","count":3,"askId":1}');
    await vi.advanceTimersByTimeAsync(1_900);
    expect(released).toBe(false);

    await vi.advanceTimersByTimeAsync(200);
    await run.settle();
    expect(released).toBe(true);
    expect(run.harness.lineTypes).toEqual([
      'ready',
      'messages.wanted',
      'message.ack',
      'message.ack',
      'message.ack',
    ]);

    await run.finish();
  });
});

describe('an interrupt or a mission’s end behind waiting messages', () => {
  const models = ['a', 'b', 'c'];

  it('sends the interrupt after those before it are read, and queues a later one', async () => {
    const run = new SettingsChat({
      onSettings: SettingsChat.unanswered,
      steps: readingAhead,
    });
    await run.start(chat.start());

    run.sendModels(['a', 'b']);
    run.harness.sendInterrupt();
    run.send({}, 'later');
    await vi.advanceTimersByTimeAsync(2_100);
    await run.settle();

    expect(run.query.readAtInterrupts).toEqual([3]);
    expect(run.query.userMessages).toHaveLength(4);

    await run.finish();
  });

  it('takes them all before the ended mission’s input closes', async () => {
    const run = new SettingsChat({
      onSettings: SettingsChat.unanswered,
      commands: new ScriptedMissionStatus({ readings: [{ complete: true }] }),
      steps: readingAhead,
    });
    await run.start(chat.start({ mission: sampleMission }));

    run.sendModels(models);
    await run.settle();
    run.query.release();
    await vi.advanceTimersByTimeAsync(2_100);
    await run.settle();
    await run.done;

    expect(run.query.userMessages).toHaveLength(1 + models.length);
    expect(
      run.harness.stdoutLines.filter((line) => line.includes('message.ack')),
    ).toEqual(models.map((id) => chat.ack(id)));
  });
});

describe('a message with settings before the session exists', () => {
  it('starts the session with what it asks for', async () => {
    const run = new SettingsChat();
    await run.startWithoutSession(
      chat.start({ model: 'sonnet', effort: 'low' }),
    );

    run.send({ model: 'opus', effort: 'max' });
    await run.settle();
    await run.startSession();
    await run.finish();

    expect(run.query.calls[0]?.options).toMatchObject({
      model: 'opus',
      effort: 'max',
    });
    expect(run.query.settingsCalls).toEqual([]);
  });

  it('asks a resumed session for the default model once it exists', async () => {
    const run = new SettingsChat();
    await run.startWithoutSession(chat.start({ resumeSessionId: 'session-1' }));

    run.send({ model: null, effort: null });
    await run.settle();
    await run.startSession();
    await run.finish();

    expect(run.query.calls[0]?.options).not.toHaveProperty('model');
    expect(run.query.calls[0]?.options).not.toHaveProperty('effort');
    expect(run.query.settingsCalls).toEqual([{ model: undefined }]);
  });
});
