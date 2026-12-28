import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { taskObjectives } from '#src/tasks/__tests__/support/in-memory-objective-links.ts';
import { MissionFixtures } from '#src/tasks/__tests__/support/missions/mission-fixtures.ts';
import { MissionStartHarness } from '#src/tasks/__tests__/support/missions/mission-start-harness.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { defaultTaskBenchLimits } from '#src/tasks/definitions/task-limits/default-task-bench-limits.ts';
import { startedMissionSchema } from '#src/tasks/missions/contracts/mission-start-routes.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let missions: MissionStartHarness;
beforeEach(async () => {
  missions = await MissionStartHarness.start();
});
afterEach(async () => {
  await missions.harness.stop();
});

describe('POST /objectives/:id/mission/start', () => {
  it('queues a chat as the agent on its default bench, with the mission', async () => {
    const answer = await missions.begin();

    expect(answer.statusCode).toBe(201);
    const { taskId, threadId } = startedMissionSchema.parse(answer.body);
    await expect(missions.harness.storedTask(taskId)).resolves.toMatchObject({
      threadId,
      kind: 'chat',
      state: 'queued',
      agentId: missions.agentId,
      benchId: missions.deskId,
      slotWeight: 2,
      repository: 'acme/app',
      links: { epic: 'https://github.com/acme/app/issues/12' },
      claudeTokenPinId: null,
      question: expect.stringContaining(
        'flight-rules mission start epic 12 --trust octocat --base main',
      ),
      mission: {
        objectiveId: taskObjectives.githubEpic,
        scopeKind: 'epic',
        scopeId: '12',
        settings: {
          trustedLogins: ['octocat'],
          baseBranch: 'main',
          ticketsInFlight: 1,
        },
      },
    });
    expect(missions.harness.eventsOf('task.updated')).not.toHaveLength(0);
  });

  it('runs a GitHub initiative and a Jira epic by their own ids', async () => {
    const initiative = await missions.begin({}, taskObjectives.initiative);
    await missions.harness.world.benchSettings.put({
      updatedBy: missions.harness.ownerId(),
      workspaceId: foundingWorkspaceId,
      benchId: missions.deskId,
      settings: { ...defaultTaskBenchLimits, maxSlots: 4 },
    });
    const jira = await missions.begin({}, taskObjectives.jiraEpic);

    for (const [answer, scope] of [
      [initiative, { scopeKind: 'initiative', scopeId: '2' }],
      [jira, { scopeKind: 'epic', scopeId: 'APP-7' }],
    ] as const) {
      const { taskId } = startedMissionSchema.parse(answer.body);
      await expect(missions.harness.storedTask(taskId)).resolves.toMatchObject({
        mission: scope,
        repository: null,
      });
    }
  });
});

describe('POST /objectives/:id/mission/start as others see it', () => {
  it('pins a lent token', async () => {
    const claudeTokenId = await missions.harness.world.claudeTokens.lend({
      agentId: missions.agentId,
      ownerUserId: missions.harness.ownerId(),
    });

    const answer = await missions.begin({ claudeTokenId });

    const { taskId } = startedMissionSchema.parse(answer.body);
    await expect(missions.harness.storedTask(taskId)).resolves.toMatchObject({
      claudeTokenPinId: claudeTokenId,
    });
  });

  it('refuses a pin of a token a colleague lent the agent', async () => {
    const claudeTokenId = await missions.harness.world.claudeTokens.lend({
      agentId: missions.agentId,
      ownerUserId: missions.harness.otherId(),
    });

    await missions.expectRefusal(await missions.begin({ claudeTokenId }), {
      statusCode: 422,
      code: 'CLAUDE_TOKEN_NOT_LENT',
    });
  });

  it('shows the objective on the task and keeps the thread out of its research', async () => {
    const { threadId } = startedMissionSchema.parse(
      (await missions.begin()).body,
    );

    const detail = await missions.harness.request({
      method: 'GET',
      url: `/api/tasks/threads/${threadId}`,
    });
    const research = await missions.harness.request({
      method: 'GET',
      url: `/objectives/${taskObjectives.githubEpic}/tasks`,
    });

    expect(detail.body).toMatchObject({
      tasks: [{ missionObjectiveId: taskObjectives.githubEpic }],
    });
    expect(research.body).toEqual({ threads: [] });
  });
});

describe('POST /objectives/:id/mission/start refusals', () => {
  it('refuses an objective the person cannot read', async () => {
    await missions.expectRefusal(
      await missions.begin({}, taskObjectives.unseen),
      {
        statusCode: 404,
        code: 'OBJECTIVE_NOT_FOUND',
      },
    );
  });

  it('refuses an objective that names no mission scope', async () => {
    await missions.expectRefusal(
      await missions.begin({}, taskObjectives.pullRequest),
      { statusCode: 422, code: 'OBJECTIVE_HAS_NO_MISSION_SCOPE' },
    );
    await expect(
      missions.harness.world.tasks.queuedWithBench(),
    ).resolves.toEqual([]);
  });

  it('refuses an unknown agent and an archived one', async () => {
    const expected = { statusCode: 404, code: 'AGENT_PROFILE_NOT_FOUND' };
    await missions.expectRefusal(
      await missions.begin({ agentId: '00000000-0000-4000-8000-000000000999' }),
      expected,
    );
    missions.harness.agents.archive(missions.agentId);
    await missions.expectRefusal(await missions.begin(), expected);
  });

  it('refuses a bench the agent is not assigned to', async () => {
    const other = await missions.harness.pairBench({ benchId: 'spare' });
    await missions.harness.reportChat(other);

    await missions.expectRefusal(await missions.begin({ benchId: other }), {
      statusCode: 409,
      code: 'BENCH_NOT_ASSIGNED',
    });
  });

  it('refuses a bench that cannot chat', async () => {
    await missions.harness.report({
      benchPrincipalId: missions.deskId,
      payload: { tasks: { ready: true } },
    });

    await missions.expectRefusal(await missions.begin(), {
      statusCode: 409,
      code: 'TASK_BENCH_CANNOT_CHAT',
    });
  });
});

/** A mission open on the epic before the test starts one. */
class AlreadyOpenMission {
  static queue(workspaceId: string, ownerUserId: string) {
    return TaskQueueing.queue(missions.harness.world, {
      workspaceId,
      kind: 'chat',
      ownerUserId,
      benchId: null,
      mission: {
        ...MissionFixtures.ASKED,
        objectiveId: taskObjectives.githubEpic,
      },
    });
  }
}

describe('POST /objectives/:id/mission/start across workspaces', () => {
  it('starts beside the person’s mission open in another workspace', async () => {
    const starter = missions.harness.ownerId();
    await AlreadyOpenMission.queue(taskIds.otherWorkspace, starter);

    expect((await missions.begin()).statusCode).toBe(201);
  });

  it('answers a colleague’s open mission in the active workspace', async () => {
    const here = foundingWorkspaceId;
    const running = await AlreadyOpenMission.queue(here, taskIds.grace);
    const refused = await missions.begin();

    expect(refused.statusCode).toBe(409);
    expect(refused.body).toMatchObject({
      code: 'MISSION_ALREADY_RUNNING',
      threadId: running.threadId,
      taskId: running.id,
    });
  });

  it('refuses a bench of another workspace the agent is assigned to', async () => {
    const { accounts, cookie, agents } = missions.harness;
    const switchTo = (workspaceId: string) =>
      accounts.auth.identity.switchWorkspace({
        headers: new Headers({ cookie }),
        workspaceId,
      });
    const other = await accounts.workspaces.create({
      name: 'Another workspace',
      ownerUserId: missions.harness.ownerId(),
    });
    await switchTo(other.id);
    const benchId = await missions.harness.pairBench({ benchId: 'elsewhere' });
    await switchTo(foundingWorkspaceId);
    const agentId = agents.add({ benchIds: [benchId] });

    await missions.expectRefusal(await missions.begin({ agentId, benchId }), {
      statusCode: 404,
      code: 'BENCH_NOT_FOUND',
    });
  });
});

describe('POST /objectives/:id/mission/start refusals of the run', () => {
  it('refuses a token that is not lent to the agent', async () => {
    await missions.expectRefusal(
      await missions.begin({
        claudeTokenId: '00000000-0000-4000-8000-000000000999',
      }),
      { statusCode: 422, code: 'CLAUDE_TOKEN_NOT_LENT' },
    );
  });

  it('refuses a mission heavier than the bench’s slots', async () => {
    await missions.expectRefusal(await missions.begin({ ticketsInFlight: 2 }), {
      statusCode: 409,
      code: 'MISSION_TOO_LARGE',
    });
  });

  it('names the open mission to a second start', async () => {
    const first = startedMissionSchema.parse((await missions.begin()).body);

    const second = await missions.begin();

    expect(second.statusCode).toBe(409);
    expect(second.body).toMatchObject({
      code: 'MISSION_ALREADY_RUNNING',
      ...first,
    });
    await expect(missions.threadCount()).resolves.toBe(1);
  });

  it.each([
    { trustedLogins: [] },
    { trustedLogins: Array.from({ length: 51 }, () => 'octocat') },
    { trustedLogins: ['octocat; rm -rf .'] },
    { baseBranch: 'main && true' },
    { baseBranch: '--force' },
    { ticketsInFlight: 0 },
    { ticketsInFlight: 21 },
  ])('refuses the settings %o', async (changes) => {
    const answer = await missions.begin(changes);

    expect(answer.statusCode).toBe(400);
    await expect(missions.threadCount()).resolves.toBe(0);
  });

  it('refuses a caller who is not signed in', async () => {
    const answer = await missions.begin({}, taskObjectives.githubEpic, null);

    expect(answer.statusCode).toBe(401);
  });
});

describe('a mission thread afterwards', () => {
  async function cancelled(): Promise<{ threadId: string; taskId: string }> {
    const started = startedMissionSchema.parse((await missions.begin()).body);
    await missions.harness.request({
      method: 'POST',
      url: `/api/tasks/${started.taskId}/cancel`,
    });
    return started;
  }

  async function expectNothingAdded(threadId: string): Promise<void> {
    const { world } = missions.harness;
    await expect(
      world.tasks.listForThread({ workspaceId: foundingWorkspaceId, threadId }),
    ).resolves.toHaveLength(1);
  }

  it('refuses a retry of the mission', async () => {
    const { threadId, taskId } = await cancelled();

    const answer = await missions.harness.request({
      method: 'POST',
      url: `/api/tasks/${taskId}/retry`,
    });

    expect(answer.body).toMatchObject({ code: 'TASK_IS_MISSION' });
    expect(answer.statusCode).toBe(409);
    await expectNothingAdded(threadId);
  });

  it('refuses a follow-up and leaves the thread answered', async () => {
    const { threadId } = await cancelled();
    await missions.harness.request({
      method: 'POST',
      url: `/api/tasks/threads/${threadId}/answered`,
    });
    const announced = missions.harness.published.length;

    const answer = await missions.harness.request({
      method: 'POST',
      url: `/api/tasks/threads/${threadId}/follow-ups`,
      payload: { question: 'And then?' },
    });

    expect(answer.body).toMatchObject({ code: 'THREAD_IS_MISSION' });
    expect(answer.statusCode).toBe(409);
    await expectNothingAdded(threadId);
    expect(missions.harness.published).toHaveLength(announced);
    await expect(
      missions.harness.world.threads.find({
        workspaceId: foundingWorkspaceId,
        threadId: threadId,
      }),
    ).resolves.toMatchObject({ status: 'answered' });
  });
});
