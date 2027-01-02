import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from 'vitest';

import { RecordedSessionQuestions } from '#src/agents/services/session-questions/__tests__/support/recorded-session-questions.ts';
import { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { AgentRunCredentialIssuerWorld } from '#src/agent-profiles/__tests__/support/run-credential-issuer/agent-run-credential-issuer-world.ts';
import { ClaimedAgentRun } from '#src/tasks/__tests__/support/claude-tokens/claimed-agent-run.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';
import { TasksModule } from '#src/tasks/module.ts';
import { InMemoryWorkspaces } from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { InProcessMembershipChanges } from '#src/workspaces/services/membership-changes/membership-changes.ts';

const databaseUrl = inject('databaseUrl');

const reading = {
  status: 'rejected',
  rateLimitType: 'five_hour',
  utilization: 1.2,
  resetsAt: '2026-03-01T15:00:00Z',
  observedAt: '2026-01-01T12:00:00Z',
} as const;

describe.skipIf(databaseUrl === null)('TasksModule.on', () => {
  let store: TasksDatabase | undefined;

  beforeAll(async () => {
    if (databaseUrl !== null) {
      store = await TasksDatabase.open({
        serverUrl: databaseUrl,
        name: 'tasks_module_wiring',
      });
    }
  });
  beforeEach(async () => {
    await store?.reset();
    await store?.claudeTokens.holdOwnTokens();
  });
  afterAll(async () => {
    await store?.close();
  });

  it('closes the questions of the session of a task that ended, as the bench', async () => {
    if (store === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run these tests');
    }
    const sessionQuestions = new RecordedSessionQuestions();
    const module = TasksModule.on({
      database: store.database,
      auth: new ServiceAccountHarness().auth,
      workspaces: new InMemoryWorkspaces(),
      liveEvents: new InProcessLiveEvents(),
      membershipChanges: new InProcessMembershipChanges(),
      sessionQuestions,
      store: null,
      agents: {
        forWorkspace: async () => null,
        namesFor: async () => new Map(),
      },
      tokenSelection: store.claudeTokens.selection,
      tokenRunReports: store.claudeTokens.runReports,
      runCredentialIssuer: new AgentRunCredentialIssuerWorld().issuer,
      runClaudeTokens: new AgentRunCredentialIssuerWorld().runClaudeTokens(),
      ownedGithub: () => undefined,
      jiraAccess: () => null,
    });
    const claimed = await TaskQueueing.claimed(store, { now: new Date() });

    await module.changes.ended({ ...claimed, sessionId: 'session-1' });

    expect(sessionQuestions.cancelCalls).toEqual([
      {
        principalId: taskIds.deskBench,
        sessionId: 'session-1',
        transaction: null,
        workspaceId: foundingWorkspaceId,
      },
    ]);
    expect(sessionQuestions.announced).toEqual([
      {
        ownerUserId: taskIds.ada,
        workspaceId: foundingWorkspaceId,
        cancelled: [],
      },
    ]);
  });
});

describe('the live events of the task routes', () => {
  let harness: TasksHarness;
  let deskId: string;
  beforeEach(async () => {
    harness = await TasksHarness.start();
    deskId = await harness.pairBench({ benchId: 'desk' });
  });
  afterEach(async () => {
    await harness.stop();
  });

  it('tells the task’s workspace of a new task and of its thread being answered', async () => {
    const { threadId, taskId } = await harness.startedTask({
      question: 'Which queue?',
      benchId: deskId,
    });
    const audience = { kind: 'workspace', workspaceId: foundingWorkspaceId };

    expect(harness.eventsOf('task.updated')).toEqual([
      {
        type: 'task.updated',
        audience,
        data: { taskId, threadId, state: 'queued' },
      },
    ]);
    expect(harness.eventsOf('task.thread-updated')).toEqual([
      {
        type: 'task.thread-updated',
        audience,
        data: { threadId, status: 'open', objectiveId: null },
      },
    ]);

    await harness.request({
      method: 'POST',
      url: `/api/tasks/threads/${threadId}/answered`,
    });

    expect(harness.eventsOf('task.thread-updated')).toContainEqual({
      type: 'task.thread-updated',
      audience,
      data: { threadId, status: 'answered', objectiveId: null },
    });
    expect(
      harness.published.filter((event) => event.audience.kind === 'person'),
    ).toEqual([]);
  });
});

describe('the agent refusals of the task routes', () => {
  const stranger = '00000000-0000-4000-8000-0000000000a9';
  let harness: TasksHarness;
  let deskId: string;
  beforeEach(async () => {
    harness = await TasksHarness.start();
    deskId = await harness.pairBench({ benchId: 'desk' });
  });
  afterEach(async () => {
    await harness.stop();
  });

  it('answers 404 to create, follow-up and retry as an unknown agent', async () => {
    const { threadId, taskId } = await harness.startedTask({
      question: 'Which queue?',
      benchId: deskId,
    });
    await harness.request({
      method: 'POST',
      url: `/api/tasks/${taskId}/cancel`,
    });
    const payload = { question: 'And why?', agentId: stranger };

    const answers = await Promise.all(
      [
        { url: '/api/tasks', payload },
        { url: `/api/tasks/threads/${threadId}/follow-ups`, payload },
        { url: `/api/tasks/${taskId}/retry`, payload: { agentId: stranger } },
      ].map((request) => harness.request({ method: 'POST', ...request })),
    );

    for (const answer of answers) {
      expect(answer).toMatchObject({
        statusCode: 404,
        body: { code: 'AGENT_PROFILE_NOT_FOUND' },
      });
    }
  });

  it('answers 409 for a bench the agent is not assigned to', async () => {
    const spareId = await harness.pairBench({ benchId: 'spare' });
    const agentId = harness.agents.add({
      benchIds: [spareId],
      defaultBenchId: spareId,
    });

    const answer = await harness.request({
      method: 'POST',
      url: '/api/tasks',
      payload: { question: 'Which queue?', benchId: deskId, agentId },
    });

    expect(answer).toMatchObject({
      statusCode: 409,
      body: { code: 'BENCH_NOT_ASSIGNED' },
    });
  });
});

describe('what a bench reports about the Claude token of an agent run', () => {
  let run: Awaited<ReturnType<typeof ClaimedAgentRun.claimed>>;
  beforeEach(async () => {
    run = await ClaimedAgentRun.claimed();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('stores a rate-limit reading from a task.update on the token', async () => {
    await run.services.benchQueue.update({
      workspaceId: foundingWorkspaceId,
      ...run.ids,
      state: 'running',
      rateLimit: reading,
    });

    await expect(run.token()).resolves.toMatchObject({
      rateLimitStatus: 'rejected',
      fiveHourUtilization: 1,
      fiveHourResetsAt: new Date(reading.resetsAt),
      observedAt: new Date(reading.observedAt),
    });
    expect(run.claudeTokens.announced).toEqual([
      { userId: taskIds.ada, claudeTokenId: run.claudeTokenId },
    ]);
  });

  it('marks the token broken when the run fails with claude_auth_failed', async () => {
    await run.failed('claude_auth_failed');

    await expect(run.token()).resolves.toMatchObject({
      brokenAt: expect.any(Date),
      brokenReason: 'Claude refused the token of this run',
    });
    expect(run.claudeTokens.announced).toEqual([
      { userId: taskIds.ada, claudeTokenId: run.claudeTokenId },
    ]);
  });

  it('leaves the token alone when the run fails for another reason', async () => {
    await run.failed('runner_error');

    await expect(run.token()).resolves.toMatchObject({ brokenAt: null });
    expect(run.claudeTokens.announced).toEqual([]);
  });

  it('leaves a value the owner added after the claim', async () => {
    run.services.clock.advance(1000);
    await run.claudeTokens.tokens.replaceValue({
      ownerUserId: taskIds.ada,
      id: run.claudeTokenId,
      sealedToken: 'sealed-again',
      lastFour: 'DDDD',
    });

    await run.failed('claude_auth_failed');

    await expect(run.token()).resolves.toMatchObject({ brokenAt: null });
    expect(run.claudeTokens.announced).toEqual([]);
  });
});

describe('when the Claude token cannot be written', () => {
  let run: Awaited<ReturnType<typeof ClaimedAgentRun.claimed>>;
  beforeEach(async () => {
    run = await ClaimedAgentRun.claimed();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const unwritable = new Error('the token store is down');

  it('still announces the state a task.update reported', async () => {
    vi.spyOn(run.claudeTokens.runReports, 'record').mockRejectedValue(
      unwritable,
    );

    await expect(
      run.services.benchQueue.update({
        workspaceId: foundingWorkspaceId,
        ...run.ids,
        state: 'waiting_on_you',
        questionId: 'question-1',
        rateLimit: reading,
      }),
    ).rejects.toThrow(unwritable);

    expect(run.services.heard.changes.at(-1)).toMatchObject({
      state: 'waiting_on_you',
    });
  });

  it('still announces the ending of a refused run', async () => {
    vi.spyOn(run.claudeTokens.runReports, 'markBroken').mockRejectedValue(
      unwritable,
    );

    await expect(run.failed('claude_auth_failed')).rejects.toThrow(unwritable);

    expect(run.services.heard.endings).toEqual([
      { taskId: run.ids.taskId, state: 'failed' },
    ]);
  });
});
