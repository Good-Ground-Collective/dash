import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { InMemoryAgentGithubGrants } from '#src/tasks/__tests__/support/agents/in-memory-agent-github-grants.ts';
import { taskObjectives } from '#src/tasks/__tests__/support/in-memory-objective-links.ts';
import { MissionStartHarness } from '#src/tasks/__tests__/support/missions/mission-start-harness.ts';
import type { TasksHttpAnswer } from '#src/tasks/__tests__/support/tasks-harness.ts';
import { ProposedMissionFixtures } from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import { startedMissionSchema } from '#src/tasks/missions/contracts/mission-start-routes.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let missions: MissionStartHarness;
beforeEach(async () => {
  missions = await MissionStartHarness.start();
  await missions.connect({
    installationId: '1',
    repositories: [
      { fullName: 'Acme/App', defaultBranch: 'trunk' },
      { fullName: 'acme/web', defaultBranch: 'develop' },
      { fullName: 'acme/old', archived: true },
    ],
  });
});
afterEach(async () => {
  await missions.harness.stop();
});

/** What a start stored on its task and thread. */
class StoredStart {
  static async expectRepository(
    answer: TasksHttpAnswer,
    repository: string | null,
    baseBranch: string,
  ): Promise<void> {
    expect(answer.statusCode).toBe(201);
    const { taskId, threadId } = startedMissionSchema.parse(answer.body);
    await expect(missions.harness.storedTask(taskId)).resolves.toMatchObject({
      repository,
      mission: { settings: { baseBranch } },
    });
    await expect(
      missions.harness.world.threads.find({
        workspaceId: foundingWorkspaceId,
        threadId,
      }),
    ).resolves.toMatchObject({ repository });
  }

  /** Leaves the initiative one open epic, in `acme/web`, so its epics share a repository. */
  static shareOneRepository(): void {
    missions.harness.holdings.store(taskObjectives.initiative, {
      level: 'initiative',
      url: 'https://github.com/orgs/acme/projects/2',
      epics: [
        ProposedMissionFixtures.epic({
          url: 'https://github.com/acme/web/issues/1',
        }),
      ],
    });
  }
}

const asked = { baseBranch: undefined };

describe('a mission on an initiative or a Jira epic', () => {
  it.each([
    ['a GitHub initiative', taskObjectives.initiative, 'initiative', '2'],
    ['a Jira epic', taskObjectives.jiraEpic, 'epic', 'APP-7'],
    [
      'a Jira initiative',
      taskObjectives.jiraInitiative,
      'initiative',
      'IDEA-3',
    ],
  ])('runs %s by its own id', async (_, objectiveId, scopeKind, scopeId) => {
    const answer = await missions.begin(
      { repository: 'acme/app' },
      objectiveId,
    );

    const { taskId } = startedMissionSchema.parse(answer.body);
    await expect(missions.harness.storedTask(taskId)).resolves.toMatchObject({
      mission: { scopeKind, scopeId },
    });
  });
});

describe('a mission on Jira work', () => {
  it.each([
    ['epic', taskObjectives.jiraEpic],
    ['initiative', taskObjectives.jiraInitiative],
  ])(
    'puts the picked repository and its default branch on an %s’s mission',
    async (_, objectiveId) => {
      const answer = await missions.begin(
        { ...asked, repository: 'acme/APP' },
        objectiveId,
      );

      await StoredStart.expectRepository(answer, 'Acme/App', 'trunk');
    },
  );

  it.each([
    ['epic', taskObjectives.jiraEpic],
    ['initiative', taskObjectives.jiraInitiative],
  ])('refuses an %s with none picked', async (_, objectiveId) => {
    await missions.expectRefusal(await missions.begin({}, objectiveId), {
      statusCode: 422,
      code: 'MISSION_REPOSITORY_REQUIRED',
    });
  });
});

describe('a mission on a GitHub epic', () => {
  it.each([
    ['none picked', undefined],
    ['another picked', 'acme/web'],
    ['an unavailable one picked', 'acme/nowhere'],
  ])('works in the epic’s repository with %s', async (_, repository) => {
    const answer = await missions.begin({ ...asked, repository });

    await StoredStart.expectRepository(answer, 'acme/app', 'trunk');
  });
});

describe('a mission on a GitHub initiative', () => {
  it.each([
    ['none picked', undefined],
    ['another picked', 'Acme/App'],
  ])(
    'works in the repository its open epics share with %s',
    async (_, repository) => {
      StoredStart.shareOneRepository();

      const answer = await missions.begin(
        { ...asked, repository },
        taskObjectives.initiative,
      );

      await StoredStart.expectRepository(answer, 'acme/web', 'develop');
    },
  );

  it('works in the picked repository when its open epics share none', async () => {
    const answer = await missions.begin(
      { ...asked, repository: 'acme/web' },
      taskObjectives.initiative,
    );

    await StoredStart.expectRepository(answer, 'acme/web', 'develop');
  });

  it('starts in no repository, unchecked, when none is shared or picked', async () => {
    missions.harness.grants.say({ state: 'not_connected' });

    const answer = await missions.begin({}, taskObjectives.initiative);

    await StoredStart.expectRepository(answer, null, 'main');
  });
});

describe('a mission’s repository the workspace cannot use', () => {
  it.each([
    ['unknown', 'acme/nowhere'],
    ['archived', 'acme/old'],
    ['on a suspended connection', 'acme/paused'],
    ['another workspace’s', 'acme/theirs'],
  ])('is refused when it is %s', async (_, repository) => {
    await missions.connect({
      installationId: '2',
      repositories: [{ fullName: 'acme/paused' }],
      suspended: true,
    });
    await missions.connect({
      installationId: '3',
      repositories: [{ fullName: 'acme/theirs' }],
      workspaceId: randomUUID(),
    });

    const answer = await missions.begin(
      { repository },
      taskObjectives.jiraEpic,
    );

    await missions.expectRefusal(answer, {
      statusCode: 422,
      code: 'MISSION_REPOSITORY_UNAVAILABLE',
    });
  });
});

describe('a mission’s repository and the agent’s GitHub App', () => {
  it.each([
    [
      'an App that does not cover the repository',
      InMemoryAgentGithubGrants.covering(['acme/web']),
      409,
      'MISSION_REPOSITORY_NOT_COVERED',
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
    missions.harness.grants.say(grant);

    const answer = await missions.begin();

    await missions.expectRefusal(answer, { statusCode, code });
  });
});

describe('a mission’s base branch', () => {
  it('is the one asked for, over the default branch', async () => {
    const answer = await missions.begin({ baseBranch: 'release' });

    await StoredStart.expectRepository(answer, 'acme/app', 'release');
  });

  it.each([
    ['the connection lists an unsafe name', 'acme/unsafe'],
    ['no connection lists the repository', 'acme/unlisted'],
    ['there is no repository', null],
  ])('is required when %s', async (_, repository) => {
    await missions.connect({
      installationId: '2',
      repositories: [
        { fullName: 'acme/unsafe', defaultBranch: 'main;rm -rf .' },
      ],
    });
    missions.harness.grants.say(
      InMemoryAgentGithubGrants.covering(['acme/unsafe', 'acme/unlisted']),
    );
    if (repository !== null) {
      missions.harness.holdings.store(taskObjectives.githubEpic, {
        url: `https://github.com/${repository}/issues/12`,
      });
    }

    const answer = await missions.begin(
      asked,
      repository === null
        ? taskObjectives.initiative
        : taskObjectives.githubEpic,
    );

    await missions.expectRefusal(answer, {
      statusCode: 422,
      code: 'MISSION_BASE_BRANCH_REQUIRED',
    });
  });
});
