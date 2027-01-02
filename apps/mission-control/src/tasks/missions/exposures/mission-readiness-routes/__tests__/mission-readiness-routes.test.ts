import Fastify, { type FastifyInstance } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import { afterEach, describe, expect, it } from 'vitest';

import { InMemoryAgentGithubGrants } from '#src/tasks/__tests__/support/agents/in-memory-agent-github-grants.ts';
import { ListedRepositories } from '#src/tasks/missions/__tests__/support/listed-repositories.ts';
import {
  missionFixtureIds,
  ProposedMissionFixtures,
} from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import { missionReadinessResponseSchema } from '#src/tasks/missions/contracts/mission-readiness.ts';
import { MissionReadinessRoutes } from '#src/tasks/missions/exposures/mission-readiness-routes/mission-readiness-routes.ts';
import { AgentGithubCheck } from '#src/tasks/missions/services/mission-readiness-checks/github-check.ts';
import { CheckedMissionReadiness } from '#src/tasks/missions/services/mission-readiness/mission-readiness.ts';
import { CheckedWorkRepositories } from '#src/tasks/missions/services/work-repositories/work-repositories.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let served: FastifyInstance;

/** The GitHub row of a Jira epic's readiness, over HTTP, for an App covering `acme/app`. */
class JiraReadiness {
  static async github(query: string) {
    const grants = new InMemoryAgentGithubGrants();
    grants.say(InMemoryAgentGithubGrants.covering(['acme/app']));
    const app = Fastify();
    served = app;
    app.setValidatorCompiler(validatorCompiler);
    app.setSerializerCompiler(serializerCompiler);
    new MissionReadinessRoutes({
      identity: {
        session: async () => ({
          kind: 'user',
          principalId: missionFixtureIds.ada,
          expiresAt: new Date('2030-01-01T00:00:00Z'),
          workspaceId: foundingWorkspaceId,
        }),
      },
      workspaces: {
        membership: async (props) => ({
          ...props,
          role: 'member',
          lastUsedAt: null,
        }),
      },
      readiness: JiraReadiness.readiness(grants),
    }).register(app);

    const answer = await app.inject({
      url: `/objectives/E1/mission/readiness?agentId=${missionFixtureIds.agent}${query}`,
    });
    return missionReadinessResponseSchema.parse(answer.json()).checks[0];
  }

  private static readiness(grants: InMemoryAgentGithubGrants) {
    const repositories = new CheckedWorkRepositories({
      grants,
      listed: ListedRepositories.of(['Acme/App', 'acme/web']),
    });
    return new CheckedMissionReadiness({
      objectives: {
        find: async () =>
          ProposedMissionFixtures.objective({
            provider: 'jira',
            url: 'https://acme.atlassian.net/browse/APP-7',
          }),
      },
      agents: {
        forWorkspace: async () => ProposedMissionFixtures.mission().agent,
      },
      checks: [new AgentGithubCheck({ grants, repositories })],
    });
  }
}

afterEach(async () => {
  await served.close();
});

describe('GET /objectives/:id/mission/readiness with a repository', () => {
  it.each([
    { title: 'warns with none', query: '', status: 'warn' },
    {
      title: 'passes a covered one',
      query: '&repository=acme/app',
      status: 'pass',
    },
    {
      title: 'fails an uncovered one',
      query: '&repository=acme/web',
      status: 'fail',
    },
    {
      title: 'fails an unavailable one',
      query: '&repository=acme/nowhere',
      status: 'fail',
    },
  ])('$title', async ({ query, status }) => {
    await expect(JiraReadiness.github(query)).resolves.toMatchObject({
      id: 'github',
      status,
    });
  });
});
