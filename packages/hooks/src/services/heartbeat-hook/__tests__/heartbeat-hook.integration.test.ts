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
import { TrackedMissionCheckout } from '#src/__tests__/support/tracked-mission-checkout/tracked-mission-checkout.js';
import type { HookCommand } from '#src/contracts/hook-event.js';
import { FileHeartbeatHook } from '#src/services/heartbeat-hook/heartbeat-hook.js';
import { FileMissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import { NotificationAbsorption } from '#src/services/permission-router/pending/notification-absorption.js';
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

class Prompts {
  static async register(questionId = 'q-1', agentId?: string): Promise<void> {
    await new PendingPermissions({ config: state.config }).register({
      sessionId,
      questionId,
      fingerprint: `fp-${questionId}`,
      agentId,
    });
  }

  /** A `permission_prompt` notification, for the given subagent when there is one. */
  static async notify(agentId?: string) {
    const payload: RecordedPayload = Payloads.for('notification');

    if (agentId !== undefined) {
      payload.agent_id = agentId;
    }

    return state.run('notification', payload);
  }

  static folder(): string {
    return path.join(
      state.directory,
      'permission-asks',
      encodeURIComponent(sessionId),
    );
  }
}

describe('FileHeartbeatHook permission prompt notification beside a routed ask', () => {
  it('writes none while the session has a live ask routed to Dash', async () => {
    await Prompts.register();

    expect(await Prompts.notify()).toBeUndefined();
  });

  it('writes one for a notification from another agent than the ask is for', async () => {
    await Prompts.register('q-1', 'agent-a');

    expect((await Prompts.notify('agent-b'))?.payload.status).toBe('question');
    expect(await Prompts.notify('agent-a')).toBeUndefined();
  });

  it('writes none for the one notification of a lone ask, even when it names no agent', async () => {
    await Prompts.register('q-1', 'agent-a');

    expect(await Prompts.notify()).toBeUndefined();
  });

  it('writes exactly one of two notifications beside one routed ask, so an unrouted prompt is reported', async () => {
    await Prompts.register();

    const beats = [await Prompts.notify(), await Prompts.notify()];

    expect(beats[0]).toBeUndefined();
    expect(beats[1]?.payload.status).toBe('question');
  });
});

describe('FileHeartbeatHook permission prompt notification when the ask has ended or cannot be read', () => {
  it('absorbs the notification of an ask that ended early once, until the next permission request', async () => {
    const absorption = new NotificationAbsorption({ config: state.config });
    await absorption.leaveCredit({
      sessionId,
      questionId: 'q-1',
      agentId: undefined,
    });

    expect(await Prompts.notify()).toBeUndefined();
    expect((await Prompts.notify())?.payload.status).toBe('question');

    await absorption.leaveCredit({
      sessionId,
      questionId: 'q-2',
      agentId: undefined,
    });
    await state.run('permission-request', Payloads.for('permission-request'));

    expect((await Prompts.notify())?.payload.status).toBe('question');
  });

  it('writes one when only a record of a hook that has gone is left', async () => {
    await Prompts.register();
    await writeFile(
      path.join(Prompts.folder(), 'q-1.ask'),
      JSON.stringify({ fingerprint: 'fp', pid: 2_147_483_000 }),
    );

    expect((await Prompts.notify())?.payload.status).toBe('question');
    expect(await readdir(Prompts.folder())).toContain('q-1.ask');
  });

  it('writes one when the record cannot be read', async () => {
    await mkdir(path.join(state.directory, 'permission-asks'), {
      recursive: true,
    });
    await writeFile(Prompts.folder(), 'not a folder');

    expect((await Prompts.notify())?.payload.status).toBe('question');
  });
});

describe('FileHeartbeatHook plugin version', () => {
  it('reports the plugin version of the folder the hook runs from', async () => {
    await state.remove();
    state = new ScratchState({
      pluginRoot: '/home/me/.claude/plugins/cache/dash/dash-heartbeats/1.20.0',
    });

    const heartbeat = await state.run(
      'user-prompt-submit',
      Payloads.for('user-prompt-submit'),
    );

    expect(heartbeat?.payload.plugin).toEqual({
      id: 'dash-heartbeats@dash',
      version: '1.20.0',
    });
  });

  it('leaves the plugin out when the folder cannot be read', async () => {
    const heartbeat = await state.run(
      'user-prompt-submit',
      Payloads.for('user-prompt-submit'),
    );

    expect(heartbeat?.payload.plugin).toBeUndefined();
  });
});

describe('FileHeartbeatHook recording a mission start tracked in another repository', () => {
  it('records the tracker repository of the marker, not the clone origin', async () => {
    const checkout = new TrackedMissionCheckout({ root: state.directory });
    await checkout.create('github:good-ground-collective/dash');
    const { config } = checkout;

    await new FileHeartbeatHook({ config }).handle({
      command: 'post-tool-use',
      harness: 'claude-code',
      stdin: JSON.stringify({
        session_id: sessionId,
        cwd: checkout.directory,
        hook_event_name: 'PostToolUse',
        tool_name: 'Bash',
        tool_input: { command: 'flight-rules mission start epic 1070' },
        tool_response: { stdout: '' },
      }),
      now: new Date('2026-12-05T10:00:00Z'),
    });

    expect(await new FileMissionScopeStore({ config }).list()).toMatchObject([
      { repository: 'good-ground-collective/dash' },
    ]);
  });
});
