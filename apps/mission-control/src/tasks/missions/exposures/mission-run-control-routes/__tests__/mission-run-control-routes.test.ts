import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HarnessPeople } from '#src/tasks/__tests__/support/people/harness-people.ts';
import { taskObjectives } from '#src/tasks/__tests__/support/in-memory-objective-links.ts';
import { MissionStartHarness } from '#src/tasks/__tests__/support/missions/mission-start-harness.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { startedMissionSchema } from '#src/tasks/missions/contracts/mission-start-routes.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let started: MissionStartHarness;

const controls = ['pause', 'resume', 'stop'] as const;

/** The owner's mission on the GitHub epic, and what these tests do to it. */
class ControlledMission {
  static async start(): Promise<string> {
    const answer = await started.begin();
    return startedMissionSchema.parse(answer.body).taskId;
  }

  static control(
    name: (typeof controls)[number],
    taskId: string,
    cookie?: string | null,
  ) {
    return started.harness.request({
      method: 'POST',
      url: `/api/tasks/${taskId}/${name}`,
      cookie,
    });
  }

  static async stored(taskId: string): Promise<Task> {
    const task = await started.harness.storedTask(taskId);
    if (task === null) {
      throw new TypeError(`No task ${taskId} is stored, wanted the mission.`);
    }
    return task;
  }

  /** The desk bench takes the mission and answers the claim id. */
  static async claimed(taskId: string): Promise<string> {
    const { harness, deskId } = started;
    const result = await harness.world.tasks.claim({
      workspaceId: foundingWorkspaceId,
      benchId: deskId,
      taskId,
      now: new Date(),
    });
    if (result.kind !== 'claimed' || result.task.claimId === null) {
      throw new TypeError(`The claim came to ${result.kind}, wanted claimed.`);
    }
    return result.task.claimId;
  }

  static async resumable(taskId: string): Promise<void> {
    const claimId = await ControlledMission.claimed(taskId);
    await started.harness.world.tasks.applyUpdate({
      workspaceId: foundingWorkspaceId,
      taskId,
      claimId,
      state: 'resumable',
      now: new Date(),
    });
  }
}

beforeEach(async () => {
  started = await MissionStartHarness.start();
  await started.harness.world.claudeTokens.lend({
    agentId: started.agentId,
    ownerUserId: started.harness.ownerId(),
  });
});

afterEach(async () => {
  await started.harness.stop();
});

describe('mission controls on a queued mission', () => {
  it('pauses and resumes at once, announcing each change once', async () => {
    const taskId = await ControlledMission.start();
    const before = started.harness.eventsOf('task.updated').length;

    expect((await ControlledMission.control('pause', taskId)).statusCode).toBe(
      202,
    );
    expect((await ControlledMission.stored(taskId)).pausedAt).not.toBeNull();
    expect((await ControlledMission.control('pause', taskId)).statusCode).toBe(
      202,
    );
    expect((await ControlledMission.control('resume', taskId)).statusCode).toBe(
      202,
    );

    expect((await ControlledMission.stored(taskId)).pausedAt).toBeNull();
    expect(started.harness.eventsOf('task.updated')).toHaveLength(before + 2);
  });

  it('cancels the mission on stop', async () => {
    const taskId = await ControlledMission.start();

    expect((await ControlledMission.control('stop', taskId)).statusCode).toBe(
      202,
    );

    const task = await ControlledMission.stored(taskId);
    expect(task.state).toBe('cancelled');
    expect(task.stopRequestedAt).not.toBeNull();
  });

  it('shows the pause on the task view', async () => {
    const taskId = await ControlledMission.start();
    await ControlledMission.control('pause', taskId);

    const view = await started.harness.request({
      method: 'GET',
      url: `/api/tasks/${taskId}`,
    });

    expect(view.body).toMatchObject({
      pausedAt: (
        await ControlledMission.stored(taskId)
      ).pausedAt?.toISOString(),
      pauseRequestedAt: null,
      stopRequestedAt: null,
    });
  });
});

describe('mission controls on a resumable mission', () => {
  it('pauses without queueing it, and queues it again on resume', async () => {
    const taskId = await ControlledMission.start();
    await ControlledMission.resumable(taskId);

    await ControlledMission.control('pause', taskId);
    expect((await ControlledMission.stored(taskId)).state).toBe('resumable');
    await ControlledMission.control('resume', taskId);

    expect(await ControlledMission.stored(taskId)).toMatchObject({
      state: 'queued',
      pausedAt: null,
    });
  });

  it('cancels it on stop', async () => {
    const taskId = await ControlledMission.start();
    await ControlledMission.resumable(taskId);

    await ControlledMission.control('stop', taskId);

    expect((await ControlledMission.stored(taskId)).state).toBe('cancelled');
  });
});

describe('mission controls on a held mission', () => {
  it('records each request for the bench and leaves the task running', async () => {
    const taskId = await ControlledMission.start();
    await ControlledMission.claimed(taskId);

    await ControlledMission.control('pause', taskId);
    expect(await ControlledMission.stored(taskId)).toMatchObject({
      pausedAt: null,
    });
    expect(
      (await ControlledMission.stored(taskId)).pauseRequestedAt,
    ).not.toBeNull();
    await ControlledMission.control('stop', taskId);

    const task = await ControlledMission.stored(taskId);
    expect(task.state).toBe('running');
    expect(task.stopRequestedAt).not.toBeNull();
    expect(task.pauseRequestedAt).toBeNull();
  });

  it('answers 202 to a pause or resume after stop and records nothing', async () => {
    const taskId = await ControlledMission.start();
    await ControlledMission.claimed(taskId);
    await ControlledMission.control('stop', taskId);

    for (const name of ['pause', 'resume'] as const) {
      expect((await ControlledMission.control(name, taskId)).statusCode).toBe(
        202,
      );
    }

    expect(await ControlledMission.stored(taskId)).toMatchObject({
      pausedAt: null,
      pauseRequestedAt: null,
    });
  });
});

describe('mission control refusals', () => {
  it.each(controls)('%s answers 409 NOT_A_MISSION otherwise', async (name) => {
    const { taskId } = await started.harness.startedTask({
      question: 'Which queue?',
      benchId: started.deskId,
    });

    const answer = await ControlledMission.control(name, taskId);

    expect(answer.statusCode).toBe(409);
    expect(answer.body).toMatchObject({ code: 'NOT_A_MISSION' });
  });

  it.each(controls)('%s answers 409 TASK_ENDED once ended', async (name) => {
    const taskId = await ControlledMission.start();
    await ControlledMission.control('stop', taskId);

    const answer = await ControlledMission.control(name, taskId);

    expect(answer.statusCode).toBe(409);
    expect(answer.body).toMatchObject({ code: 'TASK_ENDED' });
  });

  it.each(controls)('%s is refused to another workspace', async (name) => {
    const taskId = await ControlledMission.start();
    const { cookie } = await HarnessPeople.outsider(started.harness);

    const other = await ControlledMission.control(name, taskId, cookie);
    const anonymous = await ControlledMission.control(name, taskId, null);

    expect(other.statusCode).toBe(404);
    expect(anonymous.statusCode).toBe(401);
    expect((await ControlledMission.stored(taskId)).state).toBe('queued');
  });

  it('leaves no mission to stop on the objective once cancelled', async () => {
    const taskId = await ControlledMission.start();
    await ControlledMission.control('stop', taskId);

    await expect(
      started.harness.world.missionRunControls.openForObjective({
        workspaceId: foundingWorkspaceId,
        objectiveId: taskObjectives.githubEpic,
      }),
    ).resolves.toBeNull();
  });
});

/** The ways an owner's session stops naming the mission's workspace. */
class OwnerElsewhere {
  static async leaves(): Promise<void> {
    started.harness.accounts.workspaces.removeMember({
      userId: started.harness.ownerId(),
      workspaceId: foundingWorkspaceId,
    });
  }

  static async switches(): Promise<void> {
    const { accounts, cookie } = started.harness;
    const workspace = await accounts.workspaces.create({
      name: 'Another workspace',
      ownerUserId: started.harness.ownerId(),
    });
    await accounts.auth.identity.switchWorkspace({
      headers: new Headers({ cookie }),
      workspaceId: workspace.id,
    });
  }
}

describe.each([
  { owner: 'has left the workspace', go: OwnerElsewhere.leaves, refusal: 409 },
  {
    owner: 'has switched to another workspace',
    go: OwnerElsewhere.switches,
    refusal: 404,
  },
])('mission controls for an owner who $owner', ({ go, refusal }) => {
  it('refuse a pause and a resume, and still stop', async () => {
    const taskId = await ControlledMission.start();
    await go();

    for (const name of ['pause', 'resume'] as const) {
      expect((await ControlledMission.control(name, taskId)).statusCode).toBe(
        refusal,
      );
    }
    expect(await ControlledMission.stored(taskId)).toMatchObject({
      state: 'queued',
      pausedAt: null,
    });

    expect((await ControlledMission.control('stop', taskId)).statusCode).toBe(
      202,
    );
    expect((await ControlledMission.stored(taskId)).state).toBe('cancelled');
  });
});
