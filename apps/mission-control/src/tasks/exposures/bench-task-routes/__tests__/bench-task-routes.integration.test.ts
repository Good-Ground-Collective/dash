import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  BenchTasksHarness,
  type PairedBench,
} from '#src/tasks/__tests__/support/bench/bench-tasks-harness.ts';
import { RevokedRunSignalCases } from '#src/tasks/__tests__/support/cases/revoked-runs/revoked-run-signal-cases.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let harness: BenchTasksHarness;
let desk: PairedBench;

beforeEach(async () => {
  harness = await BenchTasksHarness.start();
  desk = await harness.pair({ name: 'desk', tasks: true });
});

afterEach(async () => {
  await harness.stop();
});

describe('a bench claim that is no longer the bench’s', () => {
  it('answers 409 TASK_LEASE_LOST to lease, updates and result with a stale claim id', async () => {
    const { task } = await harness.claimed({ bench: desk });
    const stale = crypto.randomUUID();

    const answers = [
      await harness.lease({ bench: desk, taskId: task.id, claimId: stale }),
      await harness.update({ bench: desk, taskId: task.id, claimId: stale }),
      await harness.result({ bench: desk, taskId: task.id, claimId: stale }),
    ];

    for (const answer of answers) {
      expect(answer).toMatchObject({
        statusCode: 409,
        body: { code: 'TASK_LEASE_LOST' },
      });
    }
  });

  it('answers 409 TASK_LEASE_LOST once the sweep ended the task', async () => {
    const { task, claimId } = await harness.claimed({ bench: desk });
    await harness.sweep.run({ now: new Date(Date.now() + 600_000) });

    const answers = [
      await harness.lease({ bench: desk, taskId: task.id, claimId }),
      await harness.update({ bench: desk, taskId: task.id, claimId }),
      await harness.result({ bench: desk, taskId: task.id, claimId }),
    ];

    expect(await harness.stored(task.id)).toMatchObject({
      state: 'failed',
      failureReason: 'bench_lost',
    });
    for (const answer of answers) {
      expect(answer).toMatchObject({
        statusCode: 409,
        body: { code: 'TASK_LEASE_LOST' },
      });
    }
  });
});

describe('a bench message that names another task than the URL', () => {
  it('answers 400 TASK_ID_MISMATCH to updates and result and changes nothing', async () => {
    const { task, claimId } = await harness.claimed({ bench: desk });
    const stored = await harness.stored(task.id);
    const other = crypto.randomUUID();

    const answers = [
      await harness.update({
        bench: desk,
        taskId: task.id,
        claimId,
        payload: { taskId: other },
      }),
      await harness.result({
        bench: desk,
        taskId: task.id,
        claimId,
        payload: { taskId: other },
      }),
    ];

    for (const answer of answers) {
      expect(answer).toMatchObject({
        statusCode: 400,
        body: { code: 'TASK_ID_MISMATCH' },
      });
    }
    expect(await harness.stored(task.id)).toEqual(stored);
  });
});

describe('a bench that names itself by its bench id, as its daemon does', () => {
  it('is offered its task, claims it, keeps its lease and reports its result', async () => {
    const task = await harness.queued({ bench: desk });
    const named = { bench: desk, benchId: 'desk', taskId: task.id };

    const offers = await harness.offers(named);
    const claim = await harness.claim(named);
    const { claimId } = await harness.stored(task.id);
    const held = { ...named, claimId: String(claimId) };
    const answers = [
      offers,
      claim,
      await harness.lease(held),
      await harness.update(held),
      await harness.result(held),
    ];

    expect(offers.body).toMatchObject({ offers: [{ taskId: task.id }] });
    expect(answers.map((answer) => answer.statusCode)).toEqual([
      200, 200, 200, 200, 204,
    ]);
    expect(await harness.stored(task.id)).toMatchObject({ state: 'done' });
  });

  it('answers 400 for an id no bench could be paired with', async () => {
    const response = await harness.offers({
      bench: desk,
      benchId: 'my%20desk',
    });

    expect(response.statusCode).toBe(400);
  });

  it('answers 403 BENCH_MISMATCH for the bench id of another bench', async () => {
    await harness.pair({ name: 'laptop', tasks: true });

    const response = await harness.offers({ bench: desk, benchId: 'laptop' });

    expect(response).toMatchObject({
      statusCode: 403,
      body: { code: 'BENCH_MISMATCH' },
    });
  });
});

describe('the bench task update route', () => {
  it('stores the question and waits on you, then clears it on running, and keeps the session', async () => {
    const { task, claimId } = await harness.claimed({ bench: desk });

    const waiting = await harness.update({
      bench: desk,
      taskId: task.id,
      claimId,
      payload: {
        state: 'waiting-on-you',
        questionId: 'question-1',
        sessionId: 'session-1',
      },
    });
    const whileWaiting = await harness.stored(task.id);
    const running = await harness.update({
      bench: desk,
      taskId: task.id,
      claimId,
      payload: { state: 'running' },
    });

    expect(waiting.statusCode).toBe(200);
    expect(whileWaiting).toMatchObject({
      state: 'waiting_on_you',
      questionId: 'question-1',
      sessionId: 'session-1',
    });
    expect(running.statusCode).toBe(200);
    expect(await harness.stored(task.id)).toMatchObject({
      state: 'running',
      questionId: null,
      sessionId: 'session-1',
    });
  });
});

describe('the bench task result route', () => {
  it('stores the outcome and ends the task', async () => {
    const { task, claimId } = await harness.claimed({ bench: desk });

    const response = await harness.result({
      bench: desk,
      taskId: task.id,
      claimId,
      payload: {
        answer: 'Use a leased queue.',
        artifactId: 'artifact-1',
        artifactVersion: 2,
        costUsd: 0.42,
        numTurns: 7,
        sessionId: 'session-1',
      },
    });

    expect(response.statusCode).toBe(204);
    expect(await harness.stored(task.id)).toMatchObject({
      state: 'done',
      answer: 'Use a leased queue.',
      resultArtifactId: 'artifact-1',
      resultArtifactVersion: 2,
      costUsd: 0.42,
      numTurns: 7,
      sessionId: 'session-1',
      endedAt: expect.any(Date),
    });
  });

  it('stores the failure of a failed task', async () => {
    const { task, claimId } = await harness.claimed({ bench: desk });

    await harness.result({
      bench: desk,
      taskId: task.id,
      claimId,
      payload: {
        outcome: 'failed',
        failure: { code: 'plugin_error', message: 'No plugin' },
      },
    });

    expect(await harness.stored(task.id)).toMatchObject({
      state: 'failed',
      failureReason: 'plugin_error',
      failureMessage: 'No plugin',
    });
  });
});

describe('a failed bench task result that names no failure', () => {
  it('stores runner_error as the failure reason', async () => {
    const { task, claimId } = await harness.claimed({ bench: desk });

    await harness.result({
      bench: desk,
      taskId: task.id,
      claimId,
      payload: { outcome: 'failed' },
    });

    expect(await harness.stored(task.id)).toMatchObject({
      state: 'failed',
      failureReason: 'runner_error',
    });
  });
});

describe('a bench task result sent twice', () => {
  it('answers 204 and changes nothing when the same result is sent again', async () => {
    const { task, claimId } = await harness.claimed({ bench: desk });
    await harness.result({
      bench: desk,
      taskId: task.id,
      claimId,
      payload: { answer: 'First' },
    });
    const stored = await harness.stored(task.id);

    const again = await harness.result({
      bench: desk,
      taskId: task.id,
      claimId,
      payload: { outcome: 'failed', answer: 'Second' },
    });

    expect(again.statusCode).toBe(204);
    expect(await harness.stored(task.id)).toEqual(stored);
  });
});

describe('the questions of a task that ended', () => {
  it('closes the open questions of the ended task’s session', async () => {
    const { task, claimId } = await harness.claimed({ bench: desk });
    await harness.update({
      bench: desk,
      taskId: task.id,
      claimId,
      payload: {
        state: 'waiting-on-you',
        questionId: 'question-1',
        sessionId: 'session-1',
      },
    });
    const open = {
      questionId: 'question-1',
      sessionId: 'session-1',
      needsYouItemId: null,
    };
    harness.questions.open.set(`${desk.principalId}/session-1`, [open]);

    await harness.result({
      bench: desk,
      taskId: task.id,
      claimId,
      payload: { outcome: 'cancelled' },
    });

    expect(harness.questions.cancelCalls).toEqual([
      {
        principalId: desk.principalId,
        sessionId: 'session-1',
        transaction: null,
        workspaceId: foundingWorkspaceId,
      },
    ]);
    expect(harness.questions.open.size).toBe(0);
    expect(harness.questions.announced).toEqual([
      {
        ownerUserId: harness.ownerUserId,
        workspaceId: foundingWorkspaceId,
        cancelled: [open],
      },
    ]);
  });

  it('closes the open questions when the sweep ends the task', async () => {
    const { task, claimId } = await harness.claimed({ bench: desk });
    await harness.update({
      bench: desk,
      taskId: task.id,
      claimId,
      payload: { sessionId: 'session-1' },
    });

    await harness.sweep.run({ now: new Date(Date.now() + 600_000) });

    expect(harness.questions.cancelCalls).toMatchObject([
      { principalId: desk.principalId, sessionId: 'session-1' },
    ]);
  });
});

RevokedRunSignalCases.define(() => ({ harness, desk }));
