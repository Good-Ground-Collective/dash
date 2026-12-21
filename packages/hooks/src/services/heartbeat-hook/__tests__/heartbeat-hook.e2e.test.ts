import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AsyncQuestionReplay } from '#src/__tests__/support/async-question-replay.js';
import {
  type CodexPayload,
  CodexFixtures,
} from '#src/__tests__/support/codex-fixtures.js';
import { RecordedPayloads } from '#src/__tests__/support/recorded-payloads.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { HooksConfig } from '#src/config/hooks-config.js';
import { FileHeartbeatHook } from '#src/services/heartbeat-hook/heartbeat-hook.js';

const run = AsyncQuestionReplay.RUN;

let state: ScratchState;

beforeEach(() => {
  state = new ScratchState();
});

afterEach(async () => {
  await state.remove();
});

describe('FileHeartbeatHook with Codex sessions', () => {
  it('replays a Codex session and its subagent as heartbeats', async () => {
    const beats = await state.replayCodex('run1-subagent');

    expect(beats.every((beat) => beat.harness === 'codex')).toBe(true);
    expect(beats.map((beat) => beat.seq)).toEqual(beats.map((_, i) => i));
    expect(beats[0]).toMatchObject({
      status: 'complete',
      workspace: { directory: '/Users/dev/scratch/codex-demo' },
    });
    const subagent = beats.filter(
      (beat) => beat.agentId === '01a22442-01fc-7f93-b5dc-f68a2da2cb9a',
    );
    expect(subagent.at(-1)).toMatchObject({
      status: 'complete',
      summary: 'README.md contains 1 word.',
      agent: { type: 'default' },
    });
    expect(subagent.map((beat) => beat.status)).toContain('working');
    expect(
      beats.find(
        (beat) =>
          beat.agentId === undefined && beat.summary?.includes('one subagent'),
      ),
    ).toMatchObject({ status: 'complete' });
    expect(await state.log()).toBe('');
  });

  it('records a Codex permission request as a question', async () => {
    const beats = await state.replayCodex('run3-permission-request');

    expect(
      beats.find((beat) => beat.status === 'question')?.question?.text,
    ).toBe('May I create the requested probe file outside the workspace?');
  });
});

describe('FileHeartbeatHook with Codex question tools', () => {
  it('opens a request_user_input question until its answer', async () => {
    const beats = await state.replayCodex('run2-request-user-input');
    const statuses = beats.map((beat) => beat.status);

    expect(beats.find((beat) => beat.status === 'question')?.question).toEqual({
      text: 'Which colour should the README mention?',
      options: [
        { label: 'Red', description: 'Mention red in README.md.' },
        { label: 'Blue', description: 'Mention blue in README.md.' },
      ],
    });
    expect(statuses[statuses.indexOf('question') + 1]).toBe('working');
    expect(statuses.at(-1)).toBe('complete');
  });
});

describe('FileHeartbeatHook with Codex async questions', () => {
  function unrelatedToolResult(): CodexPayload {
    const toolResult = AsyncQuestionReplay.event('post-tool-use');
    return {
      ...toolResult,
      payload: {
        ...toolResult.payload,
        tool_name: 'exec',
        tool_use_id: 'unrelated-tool-result',
      },
    };
  }

  it('keeps an async question open through tool results and the turn end', async () => {
    const capture = CodexFixtures.run(run);
    const replay = [
      ...capture.slice(0, 4),
      unrelatedToolResult(),
      ...capture.slice(4),
    ];
    const beats = await state.replayCodex(run, replay);

    expect(capture.slice(0, 4).at(-1)?.command).toBe('post-tool-use');
    expect(beats.map((beat) => beat.status)).toEqual([
      'complete',
      'working',
      'question',
      'complete',
    ]);
    expect(beats[2]?.question).toEqual({
      text: 'Which colour do you prefer?',
      options: [{ label: 'red' }, { label: 'blue' }],
    });
  });

  it('clears an async question on the next prompt', async () => {
    const capture = CodexFixtures.run(run);
    const replay = [
      ...capture.slice(0, 5),
      AsyncQuestionReplay.event('user-prompt-submit'),
    ];
    const beats = await state.replayCodex(run, replay);

    expect(replay).toHaveLength(6);
    expect(beats.map((beat) => beat.status)).toEqual([
      'complete',
      'working',
      'question',
      'working',
    ]);
  });
});

describe('FileHeartbeatHook in a task session', () => {
  const handle = (config: HooksConfig) =>
    new FileHeartbeatHook({ config }).handle({
      command: 'user-prompt-submit',
      harness: 'claude-code',
      stdin: JSON.stringify(
        RecordedPayloads.for('user-prompt-submit', {
          cwd: state.directory,
          transcriptPath: 'unused',
        }),
      ),
      now: new Date('2026-11-27T09:30:00Z'),
    });

  it('sends the task id on the heartbeat when DASH_TASK_ID is set', async () => {
    const config = HooksConfig.fromEnvironment({
      DASH_TASK_ID: 'task-1',
      DASH_STATE_DIR: state.directory,
      AGENTIC_STATE_DIR: state.config.mailboxRoot,
    });

    expect((await handle(config))?.payload.taskId).toBe('task-1');
  });

  it('sends none without it', async () => {
    expect((await handle(state.config))?.payload.taskId).toBeUndefined();
  });

  it('writes no heartbeat for a permission_prompt notification, since the task runtime routes the ask', async () => {
    const config = HooksConfig.fromEnvironment({
      DASH_TASK_ID: 'task-1',
      DASH_STATE_DIR: state.directory,
      AGENTIC_STATE_DIR: state.config.mailboxRoot,
    });

    const heartbeat = await new FileHeartbeatHook({ config }).handle({
      command: 'notification',
      harness: 'claude-code',
      stdin: JSON.stringify(
        RecordedPayloads.for('notification', {
          cwd: state.directory,
          transcriptPath: 'unused',
        }),
      ),
      now: new Date('2026-11-27T09:30:00Z'),
    });

    expect(heartbeat).toBeUndefined();
  });
});
