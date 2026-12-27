import { WorkspaceSwitch } from '#src/auth/__tests__/support/workspaces/workspace-switch.ts';
import { HarnessPeople } from '#src/tasks/__tests__/support/people/harness-people.ts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { taskObjectives } from '#src/tasks/__tests__/support/in-memory-objective-links.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';

const question = 'Which queue suits this epic?';

let harness: TasksHarness;
let deskId: string;
beforeEach(async () => {
  harness = await TasksHarness.start();
  deskId = await harness.pairBench({ benchId: 'desk' });
});
afterEach(async () => {
  await harness.stop();
});

describe('POST /api/tasks with a GitHub epic', () => {
  it('links a GitHub epic’s thread and task, and runs the task in the epic’s repository', async () => {
    const answer = await harness.createTask({
      question,
      benchId: deskId,
      objectiveId: taskObjectives.githubEpic,
    });

    expect(answer.statusCode).toBe(201);
    expect(answer.body).toMatchObject({
      thread: {
        scopeKind: 'epic',
        scopeId: taskObjectives.githubEpic,
        repository: 'acme/app',
      },
      task: { repository: 'acme/app', state: 'queued' },
    });
    expect(
      (await harness.storedTask(harness.createdTaskId(answer)))?.links,
    ).toEqual({
      epic: 'https://github.com/acme/app/issues/12',
    });
  });
});

describe('POST /api/tasks with an initiative or a Jira epic', () => {
  it('links an initiative or a Jira epic with no repository', async () => {
    const initiative = await harness.createTask({
      question,
      benchId: deskId,
      objectiveId: taskObjectives.initiative,
    });
    const jira = await harness.createTask({
      question,
      benchId: deskId,
      objectiveId: taskObjectives.jiraEpic,
    });

    expect(initiative.body).toMatchObject({
      thread: { scopeKind: 'initiative', repository: null },
      task: { repository: null },
    });
    expect(jira.body).toMatchObject({
      thread: { scopeKind: 'epic', repository: null },
      task: { repository: null },
    });
    expect(
      (await harness.storedTask(harness.createdTaskId(initiative)))?.links,
    ).toEqual({
      initiative: 'https://github.com/orgs/acme/projects/2',
    });
    expect(
      (await harness.storedTask(harness.createdTaskId(jira)))?.links,
    ).toEqual({
      epic: 'https://acme.atlassian.net/browse/APP-7',
    });
  });
});

describe('POST /api/tasks with an objective that cannot be used', () => {
  it('answers 404 for an unknown objective, and for one the person cannot see', async () => {
    const unknown = await harness.createTask({
      question,
      benchId: deskId,
      objectiveId: taskObjectives.unseen,
    });
    const graceBench = await harness.pairBench({
      benchId: 'grace-desk',
      cookie: harness.otherCookie,
    });
    await WorkspaceSwitch.toNew({
      accounts: harness.accounts,
      userId: harness.otherId(),
      cookie: harness.otherCookie,
    });
    const foreign = await harness.createTask({
      question,
      benchId: graceBench,
      objectiveId: taskObjectives.githubEpic,
      cookie: harness.otherCookie,
    });

    expect(unknown.statusCode).toBe(404);
    expect(unknown.body).toMatchObject({ code: 'OBJECTIVE_NOT_FOUND' });
    expect(foreign.statusCode).toBe(404);
    expect(harness.eventsOf('task.updated')).toEqual([]);
  });

  it('tells the owner which objective the thread is linked to', async () => {
    await harness.createTask({
      question,
      benchId: deskId,
      objectiveId: taskObjectives.githubEpic,
    });

    expect(harness.eventsOf('task.thread-updated')).toMatchObject([
      { data: { status: 'open', objectiveId: taskObjectives.githubEpic } },
    ]);
  });
});

describe('GET /objectives/:id/tasks', () => {
  it('lists the objective’s threads newest first with their latest task, and the answer once done', async () => {
    const first = await harness.createTask({
      question: 'First?',
      benchId: deskId,
      objectiveId: taskObjectives.githubEpic,
    });
    await harness.createTask({
      question: 'Unlinked',
      benchId: deskId,
    });
    await harness.createTask({
      question: 'Elsewhere',
      benchId: deskId,
      objectiveId: taskObjectives.initiative,
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await harness.createTask({
      question: 'Second?',
      benchId: deskId,
      objectiveId: taskObjectives.githubEpic,
    });
    await TaskQueueing.finished(harness.world, {
      taskId: harness.createdTaskId(first),
      benchId: deskId,
      artifact: { id: 'artifact-1', version: 1 },
    });

    const answer = await harness.request({
      method: 'GET',
      url: `/objectives/${taskObjectives.githubEpic}/tasks`,
    });

    expect(answer.statusCode).toBe(200);
    expect(answer.body).toMatchObject({
      threads: [
        { title: 'Second?', latestTask: { state: 'queued' } },
        {
          title: 'First?',
          status: 'open',
          latestTask: {
            state: 'done',
            resultArtifactId: 'artifact-1',
            resultArtifactVersion: 1,
          },
        },
      ],
    });
  });
});

describe('GET /objectives/:id/tasks for someone else', () => {
  it('lists a colleague the thread, another workspace nothing, and nothing without a sign-in', async () => {
    await harness.createTask({
      question,
      benchId: deskId,
      objectiveId: taskObjectives.githubEpic,
    });
    const url = `/objectives/${taskObjectives.githubEpic}/tasks`;
    const outsider = await HarnessPeople.outsider(harness);

    const colleague = await harness.request({
      method: 'GET',
      url,
      cookie: harness.otherCookie,
    });
    const elsewhere = await harness.request({
      method: 'GET',
      url,
      cookie: outsider.cookie,
    });
    const anonymous = await harness.request({
      method: 'GET',
      url,
      cookie: null,
    });

    expect(colleague.body).toMatchObject({ threads: [{ title: question }] });
    expect(elsewhere).toEqual({ statusCode: 200, body: { threads: [] } });
    expect(JSON.stringify(elsewhere.body)).not.toContain(question);
    expect(anonymous.statusCode).toBe(401);
  });
});
