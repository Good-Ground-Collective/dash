import { DBOS } from '@dbos-inc/dbos-sdk';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from 'vitest';

import {
  BenchTasksHarness,
  type PairedBench,
} from '#src/tasks/__tests__/support/bench/bench-tasks-harness.ts';
import { taskObjectives } from '#src/tasks/__tests__/support/in-memory-objective-links.ts';
import {
  InMemoryJiraRuns,
  jiraRunToken,
} from '#src/tasks/__tests__/support/jira-runs/in-memory-jira-runs.ts';
import { JiraClaimLoss } from '#src/tasks/__tests__/support/jira-runs/jira-claim-loss.ts';
import {
  jiraIdeaUrl,
  JiraRunTasks,
} from '#src/tasks/__tests__/support/jira-runs/jira-credential-runs.ts';
import { ProposedMissionFixtures } from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import { CredentialRuns } from '#src/tasks/__tests__/support/run-credential-release/credential-runs.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const site = 'acme.atlassian.net';

let harness: BenchTasksHarness;
let runs: CredentialRuns;
let desk: PairedBench;
let warn: MockInstance<typeof DBOS.logger.warn>;

beforeEach(async () => {
  harness = await BenchTasksHarness.start();
  desk = await harness.pair({ name: 'desk', tasks: true });
  runs = new CredentialRuns({ harness, bench: desk });
  const logger = DBOS.logger;
  vi.spyOn(DBOS, 'logger', 'get').mockReturnValue(logger);
  warn = vi.spyOn(logger, 'warn').mockReturnValue();
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await harness.stop();
});

class Missions {
  static claimed(changes = JiraRunTasks.mission()) {
    return JiraRunTasks.claimedMission({ harness, runs, changes });
  }
}

const otherLogins = {
  work: 'agent',
  github: { token: expect.stringMatching(/^ghs_/u) },
  claude: { token: expect.stringMatching(/^sk-ant-/u) },
};

describe('the Jira part of a run’s credentials', () => {
  it('gives a mission on a Jira epic the login and the tracker settings', async () => {
    const run = await Missions.claimed();

    const answer = await run.fetch();

    expect(answer.body).toMatchObject({
      ...otherLogins,
      jira: {
        token: jiraRunToken,
        expiresAt: '2030-01-01T01:00:00.000Z',
        cloudId: 'cloud-1',
        site,
        project: 'APP',
        discoveryProject: null,
        repository: 'acme/app',
        requesterAccountId: null,
      },
    });
    expect(harness.jira.asked).toEqual([
      { workspaceId: foundingWorkspaceId, site },
    ]);
    await expect(run.stored()).resolves.toMatchObject({
      jiraAccess: { site, kind: 'app' },
    });
  });

  it('gives a preparation chat on an initiative both projects', async () => {
    harness.jira.objectives.store(taskObjectives.jiraInitiative, {
      provider: 'jira',
      site,
      level: 'initiative',
      url: jiraIdeaUrl,
      epics: [
        ProposedMissionFixtures.epic({
          url: 'https://acme.atlassian.net/browse/WEB-2',
        }),
      ],
    });
    const run = await Missions.claimed({
      kind: 'chat',
      links: { initiative: jiraIdeaUrl },
      preparationObjectiveId: taskObjectives.jiraInitiative,
    });

    const answer = await run.fetch();

    expect(answer.body).toMatchObject({
      jira: { project: 'WEB', discoveryProject: 'IDEA', repository: null },
    });
  });
});

describe('the requester of a run with a Jira login', () => {
  it('gives the account id of the starter’s own connection to the site', async () => {
    harness.jira.people.connect({
      workspaceId: foundingWorkspaceId,
      userId: harness.ownerUserId,
      site,
      accountId: 'account-of-the-starter',
    });
    const run = await Missions.claimed();

    const answer = await run.fetch();

    expect(answer.body).toMatchObject({
      jira: { requesterAccountId: 'account-of-the-starter' },
    });
  });

  it('leaves no timer running once it has answered', async () => {
    const run = await Missions.claimed();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    await run.fetch();

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('which runs get a Jira login', () => {
  it.each([
    ['an ordinary task about a Jira epic', { links: { epic: jiraIdeaUrl } }],
    [
      'a mission on a GitHub epic',
      JiraRunTasks.mission({
        objectiveId: taskObjectives.githubEpic,
        url: 'https://github.com/acme/app/issues/12',
      }),
    ],
  ])('says nothing of Jira for %s', async (_, changes) => {
    const run = await Missions.claimed(changes);

    const answer = await run.fetch();

    expect(answer.statusCode).toBe(200);
    expect(answer.body).not.toHaveProperty('jira');
    expect(harness.jira.asked).toEqual([]);
  });

  it('says nothing of Jira for an ordinary run without an agent', async () => {
    const run = await runs.claimed({ agent: false });

    const answer = await runs.fetch(run);

    expect(answer.body).toMatchObject({ work: 'personal' });
    expect(answer.body).not.toHaveProperty('jira');
  });

  it('gives a mission without an agent the agents’ login', async () => {
    const run = await runs.claimed({
      agent: false,
      changes: JiraRunTasks.mission(),
    });

    const answer = await runs.fetch(run);

    expect(answer.body).toMatchObject({
      work: 'personal',
      jira: { token: jiraRunToken },
    });
  });
});

describe('the Jira access kept on a task', () => {
  it('keeps the latest access given, through a fetch that gets no login', async () => {
    const run = await Missions.claimed();
    await run.fetch();

    harness.jira.answer = async () => InMemoryJiraRuns.login('service-account');
    await run.fetch();
    harness.jira.answer = async () => ({ login: null, reason: 'app-broken' });
    const answer = await run.fetch();

    expect(answer.body).toMatchObject({ jira: { reason: 'app-broken' } });
    await expect(run.stored()).resolves.toMatchObject({
      jiraAccess: { site, kind: 'service-account' },
    });
  });

  it('clears the record when the task is queued again', async () => {
    const run = await Missions.claimed();
    await run.fetch();
    const held = await run.stored();
    await harness.world.chatTasks.releaseLapsed({
      taskId: run.taskId,
      leaseExpiredBefore: new Date(Date.now() + 2 * taskLimits.leaseTtlMs),
      now: new Date(),
    });
    await harness.world.chatTasks.resume({
      workspaceId: held.workspaceId,
      taskId: run.taskId,
    });

    await expect(run.stored()).resolves.toMatchObject({ jiraAccess: null });
  });
});

describe('a run that gets no Jira login', () => {
  it.each([
    'site-not-connected',
    'nothing-connected',
    'app-removed',
    'service-account-broken',
    'unavailable',
  ] as const)(
    'gives the other logins with the reason %s when Jira’s login can’t be had',
    async (reason) => {
      harness.jira.answer = async () => ({ login: null, reason });
      const run = await Missions.claimed();

      const answer = await run.fetch();

      expect(answer.body).toMatchObject({ ...otherLogins, jira: { reason } });
      await expect(run.stored()).resolves.toMatchObject({ jiraAccess: null });
    },
  );

  it('says access is off on a server with no Jira token secret', async () => {
    harness.jira.on = false;
    const run = await Missions.claimed();

    const answer = await run.fetch();

    expect(answer.body).toMatchObject({
      ...otherLogins,
      jira: { reason: 'access-off' },
    });
  });

  it('never looks at an objective of another workspace', async () => {
    const run = await Missions.claimed(
      JiraRunTasks.mission({ objectiveId: taskObjectives.unseen }),
    );

    const answer = await run.fetch();

    expect(answer.body).toMatchObject({
      ...otherLogins,
      jira: { reason: 'objective-not-found' },
    });
    expect(harness.jira.asked).toEqual([]);
  });
});

describe('a failure while a Jira login is gathered', () => {
  it('gives the other logins, and logs no secret, when the login throws', async () => {
    harness.jira.answer = () =>
      Promise.reject(new TypeError(`Atlassian refused ${jiraRunToken}`));
    const run = await Missions.claimed();

    const answer = await run.fetch();

    expect(answer.body).toMatchObject({
      ...otherLogins,
      jira: { reason: 'unavailable' },
    });
    expect(warn.mock.calls).toEqual([
      [`No Jira login for task ${run.taskId}: TypeError`],
    ]);
    expect(answer.text).not.toContain(jiraRunToken);
  });

  it('gives no login when keeping the access fails', async () => {
    vi.spyOn(harness.world.runJiraAccess, 'record').mockRejectedValue(
      new Error(`database down near ${jiraRunToken}`),
    );
    const run = await Missions.claimed();

    const answer = await run.fetch();

    expect(answer.body).toMatchObject({
      ...otherLogins,
      jira: { reason: 'unavailable' },
    });
    expect(answer.text).not.toContain(jiraRunToken);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(jiraRunToken);
    expect(JSON.stringify(await run.stored())).not.toContain(jiraRunToken);
  });
});

describe('the time and the claim a Jira login is gathered in', () => {
  it('answers a slow Jira as unavailable, and keeps nothing when its login comes late', async () => {
    const asked = Promise.withResolvers<void>();
    const late =
      Promise.withResolvers<ReturnType<typeof InMemoryJiraRuns.login>>();
    harness.jira.answer = () => {
      asked.resolve();
      return late.promise;
    };
    const run = await Missions.claimed();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    const fetching = run.fetch();
    await asked.promise;
    await vi.advanceTimersByTimeAsync(8_000);
    const answer = await fetching;
    late.resolve(InMemoryJiraRuns.login('app'));
    await vi.runAllTimersAsync();

    expect(answer.body).toMatchObject({
      ...otherLogins,
      jira: { reason: 'unavailable' },
    });
    await expect(run.stored()).resolves.toMatchObject({ jiraAccess: null });
  });

  it.each([
    ['lapsed', 'TASK_LEASE_LOST'],
    ['revoked', 'CREDENTIALS_REVOKED'],
  ] as const)(
    'refuses a claim that %s while the login was gathered, and gives no login',
    async (happened, code) => {
      const run = await Missions.claimed();
      harness.jira.answer = async () => {
        await JiraClaimLoss.of({ harness, taskId: run.taskId, happened });
        return InMemoryJiraRuns.login('app');
      };
      vi.useFakeTimers({ toFake: ['Date'] });

      const answer = await run.fetch();

      expect(answer.statusCode).toBe(409);
      expect(answer.body).toMatchObject({ code });
      expect(answer.text).not.toContain(jiraRunToken);
      await expect(run.stored()).resolves.toMatchObject({ jiraAccess: null });
    },
  );
});
