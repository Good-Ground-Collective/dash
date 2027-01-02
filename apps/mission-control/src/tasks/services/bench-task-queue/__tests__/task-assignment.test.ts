import { taskAssigned } from '@good-ground-collective/agentic-communication-standards';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { MissionFixtures } from '#src/tasks/__tests__/support/missions/mission-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let services: TaskServicesWorld;
beforeEach(async () => {
  services = new TaskServicesWorld();
  await services.allowPersonalWork();
  services.startClock();
});
afterEach(() => {
  vi.useRealTimers();
});

const bench = taskIds.deskBench;

describe('TaskAssignment limits', () => {
  it("carries the bench's own limits, and the chat limits for a chat", async () => {
    await services.world.benchSettings.put({
      updatedBy: taskIds.ada,
      workspaceId: foundingWorkspaceId,
      benchId: bench,
      settings: {
        taskTimeLimitMinutes: 45,
        chatSilenceLimitMinutes: 90,
        chatIdleTimeoutMinutes: 10,
      },
    });
    const research = await services.asked();
    services.capableBenches.allowChat(bench);
    const chat = await TaskQueueing.queue(services.world, { kind: 'chat' });

    const researchMessage = await services.benchQueue.claim({
      workspaceId: foundingWorkspaceId,
      benchId: bench,
      taskId: research.id,
    });
    const chatMessage = await services.benchQueue.claim({
      workspaceId: foundingWorkspaceId,
      benchId: bench,
      taskId: chat.id,
    });

    expect(researchMessage.payload.limits).toEqual({
      maxRunSeconds: 2700,
      permissionWaitSeconds: 900,
    });
    expect(chatMessage.payload.limits).toEqual({
      maxRunSeconds: 2700,
      permissionWaitSeconds: 900,
      silenceLimitSeconds: 5400,
      idleTimeoutSeconds: 600,
    });
  });
});

describe('TaskAssignment agent', () => {
  it('names the agent in the message, and no agent for its owner’s own task', async () => {
    const agentId = services.agents.add({});
    services.capableBenches.allowAgents(bench);
    await services.world.claudeTokens.lend({ agentId });
    const own = await services.asked();
    const { task } = await services.queue.create({
      userId: taskIds.ada,
      workspaceId: foundingWorkspaceId,
      question: 'As the researcher?',
      benchId: bench,
      agentId,
    });

    const ownMessage = await services.benchQueue.claim({
      workspaceId: foundingWorkspaceId,
      benchId: bench,
      taskId: own.id,
    });
    const agentMessage = await services.benchQueue.claim({
      workspaceId: foundingWorkspaceId,
      benchId: bench,
      taskId: task.id,
    });

    expect(agentMessage.schemaVersion).toBe(taskAssigned.version);
    expect(agentMessage.payload.agentId).toBe(agentId);
    expect(ownMessage.payload.agentId).toBeUndefined();
    expect(agentMessage.payload.work).toBe('agent');
    expect(ownMessage.payload.work).toBe('personal');
  });
});

describe('TaskAssignment mission', () => {
  it('names the mission and its slots in the message', async () => {
    services.capableBenches.allowChat(bench);
    const chat = await TaskQueueing.queue(services.world, {
      kind: 'chat',
      slotWeight: 2,
      mission: {
        objectiveId: 'I_epic',
        scopeKind: 'epic',
        scopeId: '1197',
        settings: {
          trustedLogins: ['octocat'],
          baseBranch: 'main',
          ticketsInFlight: 1,
          sandbox: 'container',
        },
      },
    });
    const plain = await services.asked();

    const message = await services.benchQueue.claim({
      workspaceId: foundingWorkspaceId,
      benchId: bench,
      taskId: chat.id,
    });
    await services.benchQueue.finish({
      workspaceId: foundingWorkspaceId,
      benchId: bench,
      taskId: chat.id,
      claimId: message.payload.claimId,
      outcome: 'done',
    });
    const other = await services.benchQueue.claim({
      workspaceId: foundingWorkspaceId,
      benchId: bench,
      taskId: plain.id,
    });

    expect(message.schemaVersion).toBe(taskAssigned.version);
    expect(message.payload.mission).toEqual({
      scope: 'epic',
      id: '1197',
      ticketsInFlight: 1,
    });
    expect(message.payload.slots).toBe(2);
    expect(other.payload.mission).toBeUndefined();
    expect(other.payload.slots).toBeUndefined();
    expect(message.payload.sandbox).toBe('container');
    expect(other.payload.sandbox).toBe('container');
  });
});

describe('TaskAssignment sandbox', () => {
  it('tells a Mac that a mission runs on the host, and a plain chat is in a container', async () => {
    services.capableBenches.allowChat(bench);
    services.capableBenches.reportOs(bench, 'darwin');
    const mission = await TaskQueueing.queue(services.world, {
      kind: 'chat',
      mission: {
        ...MissionFixtures.ASKED,
        settings: { ...MissionFixtures.ASKED.settings, sandbox: 'host' },
      },
    });
    const plain = await TaskQueueing.queue(services.world, { kind: 'chat' });

    const hosted = await services.benchQueue.claim({
      workspaceId: foundingWorkspaceId,
      benchId: bench,
      taskId: mission.id,
    });
    await services.benchQueue.finish({
      workspaceId: foundingWorkspaceId,
      benchId: bench,
      taskId: mission.id,
      claimId: hosted.payload.claimId,
      outcome: 'done',
    });
    const chatted = await services.benchQueue.claim({
      workspaceId: foundingWorkspaceId,
      benchId: bench,
      taskId: plain.id,
    });

    expect(hosted.payload.sandbox).toBe('host');
    expect(chatted.payload.sandbox).toBe('container');
  });
});

describe('TaskAssignment network', () => {
  it('keeps local when a resumable chat is queued and claimed again', async () => {
    services.capableBenches.allowChat(bench);
    const chat = await TaskQueueing.queue(services.world, {
      kind: 'chat',
      network: 'local',
    });
    const claim = { benchId: bench, taskId: chat.id };
    const first = await services.benchQueue.claim({
      workspaceId: foundingWorkspaceId,
      ...claim,
    });
    await services.benchQueue.update({
      workspaceId: foundingWorkspaceId,
      ...claim,
      claimId: first.payload.claimId,
      state: 'resumable',
      sessionId: 'session-1',
    });
    await services.said(chat.id, 'Carry on.');

    const again = await services.benchQueue.claim({
      workspaceId: foundingWorkspaceId,
      ...claim,
    });

    expect([first.payload.network, again.payload.network]).toEqual([
      'local',
      'local',
    ]);
  });

  it('says internet for a task nobody asked anything of', async () => {
    const task = await services.asked();

    const message = await services.benchQueue.claim({
      workspaceId: foundingWorkspaceId,
      benchId: bench,
      taskId: task.id,
    });

    expect(message.payload.network).toBe('internet');
  });
});

describe('TaskAssignment model and effort', () => {
  it('carries the model and effort a chat stores', async () => {
    services.capableBenches.allowChat(bench);
    const chat = await TaskQueueing.queue(services.world, {
      kind: 'chat',
      model: 'opus',
      effort: 'high',
    });

    const message = await services.benchQueue.claim({
      workspaceId: foundingWorkspaceId,
      benchId: bench,
      taskId: chat.id,
    });

    expect(message.payload).toMatchObject({ model: 'opus', effort: 'high' });
  });

  it('carries them again when a resumable chat is queued and claimed again', async () => {
    services.capableBenches.allowChat(bench);
    const chat = await TaskQueueing.queue(services.world, {
      kind: 'chat',
      model: 'opus',
      effort: 'high',
    });
    const claim = { benchId: bench, taskId: chat.id };
    const first = await services.benchQueue.claim({
      workspaceId: foundingWorkspaceId,
      ...claim,
    });
    await services.benchQueue.update({
      workspaceId: foundingWorkspaceId,
      ...claim,
      claimId: first.payload.claimId,
      state: 'resumable',
      sessionId: 'session-1',
    });
    await services.said(chat.id, 'Carry on.');

    const again = await services.benchQueue.claim({
      workspaceId: foundingWorkspaceId,
      ...claim,
    });

    expect(again.payload).toMatchObject({
      resumeSessionId: 'session-1',
      model: 'opus',
      effort: 'high',
    });
  });

  it('leaves both out for a task that stores neither', async () => {
    const task = await services.asked();

    const message = await services.benchQueue.claim({
      workspaceId: foundingWorkspaceId,
      benchId: bench,
      taskId: task.id,
    });

    expect(message.payload.model).toBeUndefined();
    expect(message.payload.effort).toBeUndefined();
  });
});
