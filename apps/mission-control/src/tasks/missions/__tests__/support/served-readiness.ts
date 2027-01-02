import Fastify, { type FastifyInstance } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import { z } from 'zod';

import {
  adaId,
  otherWorkspaceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { StoredObjectiveDependencyCycles } from '#src/objectives/services/objective-dependency-cycles/objective-dependency-cycles.ts';
import { ListedRepositories } from '#src/tasks/missions/__tests__/support/listed-repositories.ts';
import { missionFixtureIds } from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import { ReadyBench } from '#src/tasks/missions/__tests__/support/ready-bench.ts';
import { StoredTickets } from '#src/tasks/missions/__tests__/support/stored-tickets.ts';
import { TaskMissionsModule } from '#src/tasks/missions/module.ts';
import { CheckedWorkRepositories } from '#src/tasks/missions/services/work-repositories/work-repositories.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const servedReadinessPropsSchema = z.object({
  app: z.custom<FastifyInstance>(),
});

/**
 * The module over HTTP, over one epic whose ticket is in a cycle through another epic, for an agent
 * with no GitHub identity and an otherwise ready bench and token. The session cookie names the
 * signed-in person, and the laptop's session is in another workspace.
 */
export class ServedReadiness {
  private readonly app: FastifyInstance;

  private constructor(props: z.input<typeof servedReadinessPropsSchema>) {
    this.app = servedReadinessPropsSchema.parse(props).app;
  }

  async readiness(
    props: { id?: string; agentId?: string; person?: string | null } = {},
  ) {
    const person = props.person === undefined ? adaId : props.person;
    return this.app.inject({
      url: `/objectives/${props.id ?? 'E1'}/mission/readiness?agentId=${props.agentId ?? missionFixtureIds.agent}`,
      headers: person === null ? {} : { cookie: person },
    });
  }

  async stop(): Promise<void> {
    await this.app.close();
  }

  static async start(): Promise<ServedReadiness> {
    const app = Fastify();
    app.setValidatorCompiler(validatorCompiler);
    app.setSerializerCompiler(serializerCompiler);
    await app.register((await ServedReadiness.module()).plugin);
    return new ServedReadiness({ app });
  }

  private static everyoneBelongs(): Pick<WorkspaceRepository, 'membership'> {
    return {
      membership: async (props) => ({
        ...props,
        role: 'member',
        lastUsedAt: null,
      }),
    };
  }

  private static async module(): Promise<TaskMissionsModule> {
    const records = await StoredTickets.holding([
      { externalId: '1', epicId: 'E1', blockedByIds: ['2'] },
      { externalId: '2', epicId: 'E3', blockedByIds: ['1'] },
    ]);
    return new TaskMissionsModule({
      ...ReadyBench.ports(),
      identity: {
        session: async ({ headers }) => {
          const principalId = headers.get('cookie');
          return principalId === null
            ? null
            : {
                kind: 'user',
                principalId,
                expiresAt: new Date('2030-01-01T00:00:00Z'),
                workspaceId:
                  principalId === missionFixtureIds.laptop
                    ? otherWorkspaceId
                    : foundingWorkspaceId,
              };
        },
      },
      workspaces: ServedReadiness.everyoneBelongs(),
      objectives: records,
      cycles: new StoredObjectiveDependencyCycles({
        reader: records,
        dependencies: records,
      }),
      agents: {
        forWorkspace: async ({ agentProfileId }) =>
          agentProfileId === missionFixtureIds.agent
            ? {
                id: agentProfileId,
                name: 'Builder',
                archived: false,
                benches: [{ benchId: missionFixtureIds.desk, isDefault: true }],
              }
            : null,
      },
      grants: { of: async () => ({ state: 'not_connected' }) },
      repositories: new CheckedWorkRepositories({
        grants: { of: async () => ({ state: 'not_connected' }) },
        listed: ListedRepositories.of([]),
      }),
      missions: { start: async () => Promise.reject(new Error('unused')) },
      preparations: { start: async () => Promise.reject(new Error('unused')) },
      doneSweep: { run: async () => 0 },
      controls: ServedReadiness.unusedControls(),
      chats: { forObjective: async () => Promise.reject(new Error('unused')) },
      tokens: {
        standingFor: async () => ({
          label: 'Work',
          rejected: false,
          headroom: 1,
          resetsAt: null,
        }),
      },
    });
  }

  /** Readiness never controls a mission, so every control rejects. */
  private static unusedControls() {
    const unused = async () => Promise.reject(new Error('unused'));
    return {
      pause: unused,
      resume: unused,
      stop: unused,
      stopForObjective: unused,
      stopOwnForObjective: unused,
      stopOpenMission: unused,
    };
  }
}
