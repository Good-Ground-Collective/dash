import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AsyncQuestionReplay } from '#src/__tests__/support/async-question-replay.js';
import {
  type CodexPayload,
  CodexFixtures,
} from '#src/__tests__/support/codex-fixtures.js';
import {
  type RecordedPayload,
  RecordedPayloads,
} from '#src/__tests__/support/recorded-payloads.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import type { HookCommand } from '#src/contracts/hook-event.js';
import { PendingPermissions } from '#src/services/permission-router/pending/pending-permissions.js';

const run = AsyncQuestionReplay.RUN;
const colourQuestion = 'Which colour do you prefer?';

const sessionId = RecordedPayloads.SESSION_ID;

let state: ScratchState;

class Payloads {
  static for(command: HookCommand): RecordedPayload {
    return RecordedPayloads.for(command, {
      cwd: state.directory,
      transcriptPath: 'unused',
    });
  }
}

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

describe('FileHeartbeatHook with an async question and later requests', () => {
  it('keeps an async question open through a permission request and the turn end', async () => {
    const replay = [
      ...AsyncQuestionReplay.questionOpen(),
      ...AsyncQuestionReplay.permissionRequestAndResult(),
      AsyncQuestionReplay.event('stop'),
    ];
    const beats = await state.replayCodex(run, replay);

    expect(beats.map((beat) => beat.status)).toEqual([
      'complete',
      'working',
      'question',
      'question',
      'working',
      'question',
    ]);
    expect(beats.at(-1)?.question?.text).toBe(colourQuestion);
  });

  it('clears an async question on the next prompt after a permission request', async () => {
    const replay = [
      ...AsyncQuestionReplay.questionOpen(),
      ...AsyncQuestionReplay.permissionRequestAndResult(),
      AsyncQuestionReplay.event('stop'),
      AsyncQuestionReplay.event('user-prompt-submit'),
      AsyncQuestionReplay.event('stop'),
    ];
    const beats = await state.replayCodex(run, replay);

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

  it('raises an async question again when a denied permission request ends the turn', async () => {
    const replay = [
      ...AsyncQuestionReplay.questionOpen(),
      ...[
        CodexFixtures.event('run3-permission-request', 'permission-request'),
        AsyncQuestionReplay.event('stop'),
      ].map((item) => AsyncQuestionReplay.inSession(item)),
    ];
    const beats = await state.replayCodex(run, replay);

    expect(beats.map((beat) => beat.status)).toEqual([
      'complete',
      'working',
      'question',
      'question',
      'question',
    ]);
    expect(beats.at(-1)?.question?.text).toBe(colourQuestion);
  });
});

describe('FileHeartbeatHook with an async question and a blocking question', () => {
  const blockingQuestion = (): CodexPayload =>
    AsyncQuestionReplay.inSession(
      CodexFixtures.event('run2-request-user-input', 'pre-tool-use'),
    );

  it('keeps an async question open through a blocking question and the turn end', async () => {
    const replay = [
      ...AsyncQuestionReplay.questionOpen(),
      blockingQuestion(),
      AsyncQuestionReplay.inSession(
        CodexFixtures.event('run2-request-user-input', 'post-tool-use'),
      ),
      AsyncQuestionReplay.event('stop'),
    ];
    const beats = await state.replayCodex(run, replay);

    expect(beats.map((beat) => beat.status)).toEqual([
      'complete',
      'working',
      'question',
      'question',
      'working',
      'question',
    ]);
    expect(beats.at(-1)?.question?.text).toBe(colourQuestion);
  });

  it('raises an async question again when an unanswered blocking question ends the turn, and only once', async () => {
    const replay = [
      ...AsyncQuestionReplay.questionOpen(),
      blockingQuestion(),
      AsyncQuestionReplay.event('stop'),
      AsyncQuestionReplay.event('stop'),
    ];
    const beats = await state.replayCodex(run, replay);

    expect(beats.map((beat) => beat.status)).toEqual([
      'complete',
      'working',
      'question',
      'question',
      'question',
    ]);
    expect(beats.at(-1)?.question?.text).toBe(colourQuestion);
  });
});

describe('FileHeartbeatHook permission requests', () => {
  it('writes nothing for a Claude Code PermissionRequest, which fires for every prompt at once', async () => {
    const heartbeat = await state.run(
      'permission-request',
      Payloads.for('permission-request'),
    );

    expect(heartbeat).toBeUndefined();
  });

  it('still asks from a Codex PermissionRequest', async () => {
    const heartbeat = await state.run(
      'permission-request',
      Payloads.for('permission-request'),
      undefined,
      'codex',
    );

    expect(heartbeat?.payload.status).toBe('question');
  });
});

describe('FileHeartbeatHook permission prompt notification beside a routed ask', () => {
  const register = async (): Promise<void> => {
    await new PendingPermissions({ config: state.config }).register({
      sessionId,
      questionId: 'q-1',
      fingerprint: 'fp',
    });
  };

  it('writes none while the session has a live ask routed to Dash', async () => {
    await register();

    const heartbeat = await state.run(
      'notification',
      Payloads.for('notification'),
    );

    expect(heartbeat).toBeUndefined();
  });

  it('writes one when only a record of a hook that has gone is left', async () => {
    await register();
    const folder = path.join(
      state.directory,
      'permission-asks',
      encodeURIComponent(sessionId),
    );
    await writeFile(
      path.join(folder, 'q-1.ask'),
      JSON.stringify({ fingerprint: 'fp', pid: 2_147_483_000 }),
    );

    const heartbeat = await state.run(
      'notification',
      Payloads.for('notification'),
    );

    expect(heartbeat?.payload.status).toBe('question');
    expect(await readdir(folder)).toContain('q-1.ask');
  });

  it('writes one when the record cannot be read', async () => {
    await mkdir(path.join(state.directory, 'permission-asks'), {
      recursive: true,
    });
    await writeFile(
      path.join(
        state.directory,
        'permission-asks',
        encodeURIComponent(sessionId),
      ),
      'not a folder',
    );

    const heartbeat = await state.run(
      'notification',
      Payloads.for('notification'),
    );

    expect(heartbeat?.payload.status).toBe('question');
  });
});
