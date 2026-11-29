import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  type CodexPayload,
  CodexFixtures,
} from '#src/__tests__/support/codex-fixtures.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';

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
  const asyncRun = 'run4-request-user-input-async';

  function unrelatedToolResult(): CodexPayload {
    const toolResult = CodexFixtures.event(asyncRun, 'post-tool-use');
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
    const run = CodexFixtures.run(asyncRun);
    const replay = [...run.slice(0, 4), unrelatedToolResult(), ...run.slice(4)];
    const beats = await state.replayCodex(asyncRun, replay);

    expect(replay).toHaveLength(run.length + 1);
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
    const run = CodexFixtures.run(asyncRun);
    const replay = [
      ...run.slice(0, 5),
      CodexFixtures.event(asyncRun, 'user-prompt-submit'),
    ];
    const beats = await state.replayCodex(asyncRun, replay);

    expect(replay).toHaveLength(6);
    expect(beats.map((beat) => beat.status)).toEqual([
      'complete',
      'working',
      'question',
      'working',
    ]);
  });
});

describe('FileHeartbeatHook with an async question and later requests', () => {
  const asyncRun = 'run4-request-user-input-async';

  function inAsyncSession(item: CodexPayload): CodexPayload {
    const opening = CodexFixtures.event(asyncRun, 'session-start');
    return CodexFixtures.inSession(item, opening.payload.session_id);
  }

  function replayUntilAsyncQuestionIsOpen(): CodexPayload[] {
    return CodexFixtures.run(asyncRun).slice(0, 4);
  }

  function permissionRequestAndResult(): CodexPayload[] {
    return [
      CodexFixtures.event('run3-permission-request', 'permission-request'),
      CodexFixtures.event('run3-permission-request', 'post-tool-use'),
    ].map(inAsyncSession);
  }

  it('keeps an async question open through a permission request and the turn end', async () => {
    const replay = [
      ...replayUntilAsyncQuestionIsOpen(),
      ...permissionRequestAndResult(),
      CodexFixtures.event(asyncRun, 'stop'),
    ];
    const beats = await state.replayCodex(asyncRun, replay);

    expect(beats.map((beat) => beat.status)).toEqual([
      'complete',
      'working',
      'question',
      'question',
      'working',
      'question',
    ]);
    expect(beats.at(-1)?.question?.text).toBe('Which colour do you prefer?');
  });

  it('clears an async question on the next prompt after a permission request', async () => {
    const replay = [
      ...replayUntilAsyncQuestionIsOpen(),
      ...permissionRequestAndResult(),
      CodexFixtures.event(asyncRun, 'stop'),
      CodexFixtures.event(asyncRun, 'user-prompt-submit'),
      CodexFixtures.event(asyncRun, 'stop'),
    ];
    const beats = await state.replayCodex(asyncRun, replay);

    expect(beats.map((beat) => beat.status)).toEqual([
      'complete',
      'working',
      'question',
      'question',
      'working',
      'question',
      'working',
      'complete',
    ]);
  });
});

describe('FileHeartbeatHook with an async question and a blocking question', () => {
  const asyncRun = 'run4-request-user-input-async';

  it('keeps an async question open through a blocking question and the turn end', async () => {
    const opening = CodexFixtures.event(asyncRun, 'session-start');
    const replay = [
      ...CodexFixtures.run(asyncRun).slice(0, 4),
      CodexFixtures.event('run2-request-user-input', 'pre-tool-use'),
      CodexFixtures.event('run2-request-user-input', 'post-tool-use'),
      CodexFixtures.event(asyncRun, 'stop'),
    ].map((item, index) =>
      index < 4
        ? item
        : CodexFixtures.inSession(item, opening.payload.session_id),
    );
    const beats = await state.replayCodex(asyncRun, replay);

    expect(beats.map((beat) => beat.status)).toEqual([
      'complete',
      'working',
      'question',
      'question',
      'working',
      'question',
    ]);
    expect(beats.at(-1)?.question?.text).toBe('Which colour do you prefer?');
  });
});

describe('FileHeartbeatHook with an async question and a permission prompt left open', () => {
  const asyncRun = 'run4-request-user-input-async';

  it('raises an async question again when a denied permission request ends the turn', async () => {
    const opening = CodexFixtures.event(asyncRun, 'session-start');
    const replay = [
      ...CodexFixtures.run(asyncRun).slice(0, 4),
      ...[
        CodexFixtures.event('run3-permission-request', 'permission-request'),
        CodexFixtures.event(asyncRun, 'stop'),
      ].map((item) =>
        CodexFixtures.inSession(item, opening.payload.session_id),
      ),
    ];
    const beats = await state.replayCodex(asyncRun, replay);

    expect(beats.map((beat) => beat.status)).toEqual([
      'complete',
      'working',
      'question',
      'question',
      'question',
    ]);
    expect(beats.at(-1)?.question?.text).toBe('Which colour do you prefer?');
  });
});
