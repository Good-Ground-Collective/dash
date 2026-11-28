import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CodexFixtures } from '#src/__tests__/support/codex-fixtures.js';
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
  it('keeps an async question open through tool results and the turn end', async () => {
    const run = CodexFixtures.run('run4-request-user-input-async');
    const toolResult = run.find((item) => item.command === 'post-tool-use');
    const beats = await state.replayCodex('run4-request-user-input-async', [
      ...run.slice(0, 4),
      ...(toolResult === undefined
        ? []
        : [
            {
              ...toolResult,
              payload: {
                ...toolResult.payload,
                tool_name: 'exec',
                tool_use_id: 'unrelated-tool-result',
              },
            },
          ]),
      ...run.slice(4),
    ]);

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
    const run = CodexFixtures.run('run4-request-user-input-async');
    const prompt = run.find((item) => item.command === 'user-prompt-submit');
    const beats = await state.replayCodex('run4-request-user-input-async', [
      ...run.slice(0, 5),
      ...(prompt === undefined ? [] : [prompt]),
    ]);

    expect(beats.map((beat) => beat.status)).toEqual([
      'complete',
      'working',
      'question',
      'working',
    ]);
  });
});
