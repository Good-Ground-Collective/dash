import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  FakeConnectFlow,
  octocatAccount,
} from '#src/connections/__tests__/support/fake-connect-flow.ts';
import { LinkedGithubAccounts } from '#src/connections/__tests__/support/linked-github-accounts.ts';
import {
  BenchTasksHarness,
  type PairedBench,
} from '#src/tasks/__tests__/support/bench/bench-tasks-harness.ts';
import { CredentialRuns } from '#src/tasks/__tests__/support/run-credential-release/credential-runs.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const minute = 60_000;
const claudeToken = 'sk-ant-oat01-test-owned-value-DDDD';
const claudeTokenUnavailable = {
  statusCode: 409,
  code: 'CLAUDE_TOKEN_UNAVAILABLE',
  error: 'Conflict',
  message: expect.any(String),
};

/** Serves the bench routes that the bench daemon's tests fake, so an answer the daemon reads is compared whole. */
let harness: BenchTasksHarness;
let desk: PairedBench;
let runs: CredentialRuns;

/** The linked GitHub accounts of a bench's pairer, ada, and of their colleague, grace. */
class LinkedAccounts {
  /** The pairer links an account of their own, which grace's run could be given by mistake. */
  static async linkPairer(): Promise<void> {
    vi.spyOn(FakeConnectFlow.prototype, 'authorizeUser').mockResolvedValueOnce({
      account: { ...octocatAccount, externalId: 'id-pairer', login: 'pairer' },
      grant: {
        accessToken: 'pairer-access',
        accessTokenExpiresAt: new Date(Date.now() + 60 * minute).toISOString(),
        refreshToken: 'pairer-refresh',
        refreshTokenExpiresAt: new Date(Date.now() + 60 * minute).toISOString(),
      },
    });
    await harness.github.link({
      userId: harness.ownerUserId,
      lifetimeMs: 60 * minute,
    });
  }

  static async linkExpiredColleague(): Promise<void> {
    await harness.github.link({ userId: taskIds.grace, lifetimeMs: -minute });
    harness.github.flow.refusesRefresh = true;
  }

  static async linkColleagueToAuthorizeAgain(): Promise<void> {
    LinkedGithubAccounts.link({
      linkedAccounts: harness.github.linkedAccounts,
      userId: taskIds.grace,
      login: 'grace',
    });
  }
}

beforeEach(async () => {
  harness = await BenchTasksHarness.start();
  desk = await harness.pair({ name: 'desk', tasks: true });
  runs = new CredentialRuns({ harness, bench: desk });
  await harness.accounts.workspaces.addMember({
    userId: taskIds.grace,
    workspaceId: foundingWorkspaceId,
    role: 'member',
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await harness.stop();
});

describe('no run of a member with no Claude token falls back to another’s', () => {
  it('neither offers nor hands their task to the bench until they hold a token of their own', async () => {
    const task = await TaskQueueing.queue(harness.world, {
      benchId: desk.principalId,
      ownerUserId: taskIds.grace,
    });

    const offered = await harness.offers({ bench: desk });
    const claimed = await harness.claim({ bench: desk, taskId: task.id });
    await harness.world.claudeTokens.holdOwnTokens([taskIds.grace]);
    const offeredWithOne = await harness.offers({ bench: desk });
    const claimedWithOne = await harness.claim({
      bench: desk,
      taskId: task.id,
    });

    expect(offered.body).toMatchObject({ offers: [] });
    expect(claimed).toMatchObject({
      statusCode: 409,
      body: { code: 'TASK_NOT_CLAIMABLE' },
    });
    expect(offeredWithOne.body).toMatchObject({
      offers: [{ taskId: task.id }],
    });
    expect(claimedWithOne.statusCode).toBe(200);
  });

  it.each([
    ['a task with no agent', false],
    ['an agent’s task', true],
  ])(
    'refuses the credentials of %s once its Claude token is gone, though the bench’s pairer holds one',
    async (_, agent) => {
      await harness.world.claudeTokens.holdOwnTokens([taskIds.grace]);
      const run = await runs.claimed({ agent, starterUserId: taskIds.grace });
      await harness.world.claudeTokens.tokens.remove({
        id: run.claudeTokenId ?? '',
        ownerUserId: taskIds.grace,
      });

      const answer = await runs.fetch(run);

      expect(answer.statusCode).toBe(409);
      expect(answer.body).toEqual(claudeTokenUnavailable);
    },
  );
});

describe('no run draws on a Claude token that is not its starter’s', () => {
  it('refuses a run whose recorded token is the pairer’s, though it still opens', async () => {
    const { claudeTokens } = harness.world;
    const id = await claudeTokens.hold({ ownerUserId: taskIds.grace });
    const run = await runs.claimed({
      agent: false,
      starterUserId: taskIds.grace,
    });
    const recorded = await claudeTokens.tokens.find({ id });
    await claudeTokens.tokens.remove({ id, ownerUserId: taskIds.grace });
    await claudeTokens.tokens.create({
      id,
      ownerUserId: harness.ownerUserId,
      label: 'Laptop',
      sealedToken: recorded?.sealedToken ?? '',
      lastFour: 'DDDD',
    });

    const answer = await runs.fetch(run);

    expect(run.claudeTokenId).toBe(id);
    expect(answer.statusCode).toBe(409);
    expect(answer.body).toEqual(claudeTokenUnavailable);
  });
});

describe('no run of a member whose linked GitHub account lapsed gets another person’s', () => {
  it.each([
    [
      'an expired grant GitHub refuses to refresh',
      LinkedAccounts.linkExpiredColleague,
    ],
    [
      'an account that must be authorized again',
      LinkedAccounts.linkColleagueToAuthorizeAgain,
    ],
  ])('answers a null GitHub for %s', async (_, lapse) => {
    const graceTokenId = await harness.world.claudeTokens.hold({
      ownerUserId: taskIds.grace,
    });
    await LinkedAccounts.linkPairer();
    await lapse();
    const own = await runs.claimed({ agent: false });
    const lapsed = await runs.claimed({
      agent: false,
      starterUserId: taskIds.grace,
    });

    const served = await runs.fetch(own);
    const answer = await runs.fetch(lapsed);

    expect(served.body).toEqual({
      work: 'personal',
      restricted: false,
      claude: { tokenId: own.claudeTokenId, token: claudeToken },
      github: {
        token: 'pairer-access',
        expiresAt: expect.any(String),
        login: 'pairer',
      },
    });
    expect(answer.statusCode).toBe(200);
    expect(answer.body).toEqual({
      work: 'personal',
      restricted: true,
      claude: { tokenId: graceTokenId, token: claudeToken },
      github: null,
    });
  });
});

describe('no run keeps or regains credentials that were revoked', () => {
  it('says so in the lease answer and refuses the run’s credentials', async () => {
    const run = await runs.claimed({ agent: false });
    const lease = { bench: desk, taskId: run.taskId, claimId: run.claimId };
    const served = await runs.fetch(run);
    const before = await harness.lease(lease);

    await harness.world.revokeRunsOf({
      userId: harness.ownerUserId,
      now: new Date(),
    });
    const after = await harness.lease(lease);
    const refused = await runs.fetch(run);

    expect(served.statusCode).toBe(200);
    expect(before.body).toMatchObject({ credentialsRevoked: false });
    expect(after.body).toEqual({
      leaseExpiresAt: expect.any(String),
      cancelRequested: false,
      credentialsRevoked: true,
    });
    expect(refused.statusCode).toBe(409);
    expect(refused.body).toEqual({
      statusCode: 409,
      code: 'CREDENTIALS_REVOKED',
      error: 'Conflict',
      message: expect.any(String),
    });
  });
});

describe('no colleague’s work starts on a Personal bench', () => {
  let tasks: TasksHarness;

  beforeEach(async () => {
    tasks = await TasksHarness.start();
  });

  afterEach(async () => {
    await tasks.stop();
  });

  it('refuses a colleague and takes the pairer’s own', async () => {
    const benchId = await tasks.pairBench({ benchId: 'desk' });
    const { principals } = tasks.accounts.repository;
    const bench = principals.get(benchId);
    if (bench === undefined) {
      throw new TypeError('The bench is not paired');
    }
    principals.set(benchId, { ...bench, personal: true });

    const theirs = await tasks.createTask({
      question: 'Which queue suits a long run?',
      benchId,
      cookie: tasks.otherCookie,
    });
    const own = await tasks.createTask({
      question: 'And a short one?',
      benchId,
    });

    expect(theirs).toMatchObject({
      statusCode: 409,
      body: { code: 'TASK_BENCH_PERSONAL' },
    });
    expect(own.statusCode).toBe(201);
  });
});
