import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InMemoryAgentGithubGrants } from '#src/tasks/__tests__/support/agents/in-memory-agent-github-grants.ts';
import { taskObjectives } from '#src/tasks/__tests__/support/in-memory-objective-links.ts';
import { PreparationStartHarness } from '#src/tasks/__tests__/support/preparation-starts/preparation-start-harness.ts';
import { preparationChatSchema } from '#src/tasks/missions/contracts/preparation-start-routes.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let preparations: PreparationStartHarness;
beforeEach(async () => {
  preparations = await PreparationStartHarness.start();
});
afterEach(async () => {
  await preparations.harness.stop();
});

describe('POST /objectives/:id/mission/prepare', () => {
  it('queues a chat as the agent on its default bench, linked to the objective', async () => {
    const answer = await preparations.prepare();

    expect(answer.statusCode).toBe(201);
    const { taskId, threadId } = preparationChatSchema.parse(answer.body);
    await expect(
      preparations.harness.storedTask(taskId),
    ).resolves.toMatchObject({
      threadId,
      kind: 'chat',
      state: 'queued',
      agentId: preparations.agentId,
      benchId: preparations.deskId,
      network: 'internet',
      mission: null,
      preparationObjectiveId: taskObjectives.githubEpic,
      repository: 'acme/app',
      links: { epic: 'https://github.com/acme/app/issues/12' },
      question: expect.stringContaining(
        'Get epic 12 ready for a mission: https://github.com/acme/app/issues/12',
      ),
    });
    await expect(
      preparations.harness.world.threads.find({
        workspaceId: foundingWorkspaceId,
        threadId,
      }),
    ).resolves.toMatchObject({
      title: 'Prepare epic 12',
      scopeKind: 'epic',
      scopeId: taskObjectives.githubEpic,
      repository: 'acme/app',
    });
  });

  it('stores the network and bench asked for', async () => {
    const answer = await preparations.prepare({
      network: 'local',
      benchId: preparations.deskId,
    });

    const { taskId } = preparationChatSchema.parse(answer.body);
    await expect(
      preparations.harness.storedTask(taskId),
    ).resolves.toMatchObject({
      network: 'local',
      benchId: preparations.deskId,
    });
  });

  it('refuses a request without an agent', async () => {
    const answer = await preparations.harness.request({
      method: 'POST',
      url: `/objectives/${taskObjectives.githubEpic}/mission/prepare`,
      payload: {},
    });

    expect(answer.statusCode).toBe(400);
  });
});

describe('POST /objectives/:id/mission/prepare after a chat', () => {
  it('starts another once the first has ended', async () => {
    const first = preparationChatSchema.parse(
      (await preparations.prepare()).body,
    );
    await preparations.harness.world.tasks.cancelQueued({
      workspaceId: foundingWorkspaceId,
      taskId: first.taskId,
      now: new Date(),
    });

    const answer = await preparations.prepare();

    expect(answer.statusCode).toBe(201);
    expect(answer.body).not.toEqual(first);
  });
});

describe('POST /objectives/:id/mission/prepare with an open chat', () => {
  it('answers with that chat and starts nothing', async () => {
    const first = await preparations.prepare();

    const second = await preparations.prepare();

    expect(second).toEqual({ statusCode: 200, body: first.body });
    await expect(preparations.threadCount()).resolves.toBe(1);
  });

  it.each([
    ['names a bench the workspace lacks', { benchId: randomUUID() }],
    ['names another repository', { repository: 'acme/nowhere' }],
    ['names an unknown agent', { agentId: randomUUID() }],
  ])('answers with that chat when the request %s', async (_, changes) => {
    const first = await preparations.prepare();

    const second = await preparations.prepare(changes);

    expect(second).toEqual({ statusCode: 200, body: first.body });
  });

  it('answers with that chat when the App no longer covers its repository', async () => {
    const first = await preparations.prepare();
    preparations.harness.grants.say(InMemoryAgentGithubGrants.covering([]));

    const second = await preparations.prepare();

    expect(second).toEqual({ statusCode: 200, body: first.body });
  });

  it('answers with an initiative’s chat when the request names no repository', async () => {
    await preparations.connect({
      installationId: '1',
      repositories: [{ fullName: 'Acme/App' }],
    });
    const first = await preparations.prepare(
      { repository: 'acme/app' },
      taskObjectives.initiative,
    );

    const second = await preparations.prepare({}, taskObjectives.initiative);

    expect(second).toEqual({ statusCode: 200, body: first.body });
  });
});

describe('POST /objectives/:id/mission/prepare twice at once', () => {
  it('makes one chat of two requests at once', async () => {
    const answers = await Promise.all([
      preparations.prepare(),
      preparations.prepare(),
    ]);

    expect(answers.map((answer) => answer.statusCode).sort()).toEqual([
      200, 201,
    ]);
    expect(answers[0]?.body).toEqual(answers[1]?.body);
    await expect(preparations.threadCount()).resolves.toBe(1);
  });
});

describe('POST /objectives/:id/mission/prepare choosing a repository', () => {
  it('stores the chosen repository as the connection spells it and lists the others', async () => {
    await preparations.connect({
      installationId: '1',
      repositories: [{ fullName: 'Acme/Web' }],
    });

    const answer = await preparations.prepare(
      { repository: 'acme/WEB' },
      taskObjectives.initiative,
    );

    const { taskId } = preparationChatSchema.parse(answer.body);
    await expect(
      preparations.harness.storedTask(taskId),
    ).resolves.toMatchObject({
      repository: 'Acme/Web',
      question: expect.stringContaining(
        '\nIts open epics are also in acme/api.\n',
      ),
    });
  });

  it('keeps the objective’s own repository when another is named', async () => {
    const answer = await preparations.prepare({ repository: 'acme/web' });

    const { taskId } = preparationChatSchema.parse(answer.body);
    await expect(
      preparations.harness.storedTask(taskId),
    ).resolves.toMatchObject({ repository: 'acme/app' });
  });

  it('refuses a request with none for an objective with none of its own', async () => {
    const answer = await preparations.prepare({}, taskObjectives.initiative);

    expect(answer).toMatchObject({
      statusCode: 422,
      body: { code: 'PREPARATION_REPOSITORY_REQUIRED' },
    });
    await expect(preparations.threadCount()).resolves.toBe(0);
  });
});

describe('POST /objectives/:id/mission/prepare with a repository it cannot use', () => {
  it.each([
    ['unknown', 'acme/nowhere'],
    ['archived', 'acme/old'],
    ['on a suspended connection', 'acme/paused'],
    ['another workspace’s', 'acme/theirs'],
  ])('refuses a repository that is %s', async (_, repository) => {
    await preparations.connect({
      installationId: '1',
      repositories: [{ fullName: 'acme/old', archived: true }],
    });
    await preparations.connect({
      installationId: '2',
      repositories: [{ fullName: 'acme/paused' }],
      suspended: true,
    });
    await preparations.connect({
      installationId: '3',
      repositories: [{ fullName: 'acme/theirs' }],
      workspaceId: randomUUID(),
    });

    const answer = await preparations.prepare(
      { repository },
      taskObjectives.initiative,
    );

    expect(answer).toMatchObject({
      statusCode: 422,
      body: { code: 'PREPARATION_REPOSITORY_UNAVAILABLE' },
    });
    await expect(preparations.threadCount()).resolves.toBe(0);
  });
});

describe('POST /objectives/:id/mission/prepare for a GitHub App', () => {
  it.each([
    [
      'an App that does not cover the repository',
      InMemoryAgentGithubGrants.covering(['acme/web']),
      409,
      'PREPARATION_REPOSITORY_NOT_COVERED',
    ],
    [
      'an agent with no App',
      { state: 'not_connected' } as const,
      404,
      'AGENT_GITHUB_APP_NOT_CONNECTED',
    ],
    [
      'a broken App',
      { state: 'broken', reason: 'The installation is gone.' } as const,
      409,
      'AGENT_GITHUB_APP_REFUSED',
    ],
    [
      'a GitHub that does not answer',
      'unreachable' as const,
      502,
      'GITHUB_UNREACHABLE',
    ],
  ])('refuses %s', async (_, grant, statusCode, code) => {
    preparations.harness.grants.say(grant);

    const answer = await preparations.prepare();

    expect(answer).toMatchObject({ statusCode, body: { code } });
    await expect(preparations.threadCount()).resolves.toBe(0);
  });
});

describe('POST /objectives/:id/mission/prepare when reading the grant fails', () => {
  it('answers 500 to a failure that is not GitHub’s, and starts nothing', async () => {
    vi.spyOn(preparations.harness.grants, 'of').mockRejectedValue(
      new Error('The private key could not be read.'),
    );

    const answer = await preparations.prepare();

    expect(answer.statusCode).toBe(500);
    expect(answer.body).not.toMatchObject({ code: 'GITHUB_UNREACHABLE' });
    await expect(preparations.threadCount()).resolves.toBe(0);
  });
});

describe('POST /objectives/:id/mission/prepare refusals', () => {
  it.each([
    [
      'a Jira objective',
      taskObjectives.jiraEpic,
      422,
      'PREPARATION_NEEDS_GITHUB',
    ],
    [
      'an objective whose URL names no scope',
      taskObjectives.pullRequest,
      422,
      'OBJECTIVE_HAS_NO_MISSION_SCOPE',
    ],
    [
      'an objective the workspace cannot see',
      taskObjectives.unseen,
      404,
      'OBJECTIVE_NOT_FOUND',
    ],
  ])('refuses %s', async (_, objectiveId, statusCode, code) => {
    const answer = await preparations.prepare({}, objectiveId);

    expect(answer).toMatchObject({ statusCode, body: { code } });
    await expect(preparations.threadCount()).resolves.toBe(0);
  });

  it('refuses an agent the workspace does not have', async () => {
    const answer = await preparations.prepare({ agentId: randomUUID() });

    expect(answer).toMatchObject({
      statusCode: 404,
      body: { code: 'AGENT_PROFILE_NOT_FOUND' },
    });
  });

  it('refuses a bench that does not run chats', async () => {
    await preparations.harness.report({
      benchPrincipalId: preparations.deskId,
      payload: { tasks: { ready: true, personal: true } },
    });

    const answer = await preparations.prepare();

    expect(answer).toMatchObject({
      statusCode: 422,
      body: { code: 'TASK_BENCH_CANNOT_CHAT' },
    });
    await expect(preparations.threadCount()).resolves.toBe(0);
  });

  it('refuses a signed-out request', async () => {
    const answer = await preparations.prepare(
      {},
      taskObjectives.githubEpic,
      null,
    );

    expect(answer.statusCode).toBe(401);
  });
});
