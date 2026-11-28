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

describe('Codex sessions', () => {
  it('turn a session with a subagent into the heartbeats a Claude Code session would send', async () => {
    const beats = await state.replayCodex('run1-subagent');

    expect(beats.every((beat) => beat.harness === 'codex')).toBe(true);
    expect(beats.map((beat) => beat.seq)).toEqual(beats.map((_, i) => i));
    expect(beats[0]).toMatchObject({
      status: 'complete',
      workspace: { directory: '/Users/dev/scratch/codex-demo' },
    });
    expect(beats.at(-1)).toMatchObject({ status: 'complete' });

    const subagent = beats.filter(
      (beat) => beat.agentId === '01a22442-01fc-7f93-b5dc-f68a2da2cb9a',
    );
    expect(subagent.map((beat) => beat.status)).toContain('working');
    expect(subagent.at(-1)).toMatchObject({
      status: 'complete',
      summary: 'README.md contains 1 word.',
      agent: { type: 'default' },
    });
    expect(
      beats.find(
        (beat) =>
          beat.agentId === undefined && beat.summary?.includes('one subagent'),
      ),
    ).toMatchObject({ status: 'complete' });
    expect(await state.log()).toBe('');
  });

  it('turn a permission request into a question with the harness explanation', async () => {
    const beats = await state.replayCodex('run3-permission-request');

    expect(
      beats.find((beat) => beat.status === 'question')?.question?.text,
    ).toBe('May I create the requested probe file outside the workspace?');
  });
});

describe('Codex question tools', () => {
  it('open a question for request_user_input that its answer clears', async () => {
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

  it('keep a request_user_input_async question open through its instant result and the turn end', async () => {
    const beats = await state.replayCodex('run4-request-user-input-async');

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

  it('clear a request_user_input_async question on the next prompt', async () => {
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
