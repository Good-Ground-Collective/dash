import { expect, it } from 'vitest';

import {
  AgentProfileFixtures,
  agentProfilePeople,
  otherAgentWorkspaceId,
} from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import { AgentProfileNotFoundError } from '#src/agent-profiles/errors.ts';
import type { AgentProfileBenchRepository } from '#src/agent-profiles/repositories/agent-profile-benches/agent-profile-bench-repository.ts';
import type { AgentProfileRepository } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { BenchNotFoundError } from '#src/benches/errors.ts';
import { foundingWorkspaceId as workspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { ada, grace } = agentProfilePeople;

export interface AgentProfileBenchStores {
  profiles: AgentProfileRepository;
  assignments: AgentProfileBenchRepository;
  principals: ServicePrincipalRepository;
}

/** How a profile's benches are stored: what replacing them keeps, which workspace they may be in, and what removing a bench leaves. */
export class AgentProfileBenchCases {
  static define(stores: () => AgentProfileBenchStores): void {
    AgentProfileBenchCases.replaces(stores);
    AgentProfileBenchCases.takesAColleaguesBench(stores);
    AgentProfileBenchCases.refusesAnotherWorkspaces(stores);
    AgentProfileBenchCases.refusesAPlainService(stores);
    AgentProfileBenchCases.followsARemovedBench(stores);
    AgentProfileBenchCases.hidesABenchTurnedService(stores);
  }

  /** A profile Ada created, two benches of hers, one of Grace's and one in another workspace. */
  static async arrange({ profiles, principals }: AgentProfileBenchStores) {
    const profile = await profiles.create(AgentProfileFixtures.adas('Scout'));
    const bench = async (
      ownerUserId: string,
      name: string,
      inWorkspace: string = workspaceId,
    ) =>
      (
        await principals.create(
          AgentProfileFixtures.bench({
            ownerUserId,
            name,
            workspaceId: inWorkspace,
          }),
        )
      ).id;
    return {
      agentProfileId: profile.id,
      forge: await bench(ada, 'Forge'),
      anvil: await bench(ada, 'Anvil'),
      graces: await bench(grace, 'Loom'),
      foreign: await bench(ada, 'Kiln', otherAgentWorkspaceId),
    };
  }

  private static replaces(stores: () => AgentProfileBenchStores): void {
    it('replaces the benches a profile had, and names each', async () => {
      const { assignments } = stores();
      const { agentProfileId, forge, anvil } =
        await AgentProfileBenchCases.arrange(stores());
      const replacement = { workspaceId, agentProfileId };

      await assignments.replace({
        ...replacement,
        benchIds: [forge],
        defaultBenchId: forge,
      });
      await assignments.replace({
        ...replacement,
        benchIds: [anvil],
        defaultBenchId: anvil,
      });

      expect(
        await assignments.listFor({
          workspaceId,
          agentProfileIds: [agentProfileId],
        }),
      ).toEqual(
        new Map([
          [
            agentProfileId,
            [{ benchId: anvil, benchName: 'Anvil', isDefault: true }],
          ],
        ]),
      );
    });
  }

  private static takesAColleaguesBench(
    stores: () => AgentProfileBenchStores,
  ): void {
    it('takes a bench a colleague paired in the profile’s workspace', async () => {
      const { assignments } = stores();
      const { agentProfileId, graces } =
        await AgentProfileBenchCases.arrange(stores());

      await assignments.replace({
        workspaceId,
        agentProfileId,
        benchIds: [graces],
        defaultBenchId: graces,
      });

      const listed = await assignments.listFor({
        workspaceId,
        agentProfileIds: [agentProfileId],
      });
      expect(listed.get(agentProfileId)).toMatchObject([{ benchId: graces }]);
    });
  }

  private static refusesAnotherWorkspaces(
    stores: () => AgentProfileBenchStores,
  ): void {
    it('keeps the benches as they were for another workspace’s bench or profile', async () => {
      const { assignments } = stores();
      const { agentProfileId, forge, foreign } =
        await AgentProfileBenchCases.arrange(stores());
      const replacement = {
        workspaceId,
        agentProfileId,
        benchIds: [forge],
        defaultBenchId: forge,
      };
      await assignments.replace(replacement);

      await expect(
        assignments.replace({ ...replacement, benchIds: [forge, foreign] }),
      ).rejects.toThrow(BenchNotFoundError);
      await expect(
        assignments.replace({
          ...replacement,
          workspaceId: otherAgentWorkspaceId,
          benchIds: [foreign],
          defaultBenchId: foreign,
        }),
      ).rejects.toThrow(AgentProfileNotFoundError);

      const listed = await assignments.listFor({
        workspaceId,
        agentProfileIds: [agentProfileId],
      });
      expect(listed.get(agentProfileId)).toMatchObject([{ benchId: forge }]);
    });
  }

  private static refusesAPlainService(
    stores: () => AgentProfileBenchStores,
  ): void {
    it('keeps the benches as they were for a service account that is no bench', async () => {
      const { assignments, principals } = stores();
      const { agentProfileId, forge } =
        await AgentProfileBenchCases.arrange(stores());
      const replacement = {
        workspaceId,
        agentProfileId,
        benchIds: [forge],
        defaultBenchId: forge,
      };
      await assignments.replace(replacement);
      const service = await principals.create({
        ...AgentProfileFixtures.bench({ ownerUserId: ada, name: 'Courier' }),
        benchId: null,
      });

      await expect(
        assignments.replace({
          ...replacement,
          benchIds: [forge, service.id],
        }),
      ).rejects.toThrow(BenchNotFoundError);

      const listed = await assignments.listFor({
        workspaceId,
        agentProfileIds: [agentProfileId],
      });
      expect(listed.get(agentProfileId)).toEqual([
        { benchId: forge, benchName: 'Forge', isDefault: true },
      ]);
    });
  }

  private static followsARemovedBench(
    stores: () => AgentProfileBenchStores,
  ): void {
    it('drops a removed bench, leaving no default when it was the default', async () => {
      const { assignments, principals } = stores();
      const { agentProfileId, forge, anvil } =
        await AgentProfileBenchCases.arrange(stores());
      await assignments.replace({
        workspaceId,
        agentProfileId,
        benchIds: [forge, anvil],
        defaultBenchId: forge,
      });

      await principals.remove({ id: forge });

      const listed = await assignments.listFor({
        workspaceId,
        agentProfileIds: [agentProfileId],
      });
      expect(listed.get(agentProfileId)).toEqual([
        { benchId: anvil, benchName: 'Anvil', isDefault: false },
      ]);
    });
  }

  private static hidesABenchTurnedService(
    stores: () => AgentProfileBenchStores,
  ): void {
    it('hides a bench turned into a service, leaving no default when it was the default', async () => {
      const { assignments, principals } = stores();
      const { agentProfileId, forge, anvil } =
        await AgentProfileBenchCases.arrange(stores());
      await assignments.replace({
        workspaceId,
        agentProfileId,
        benchIds: [forge, anvil],
        defaultBenchId: forge,
      });

      await principals.update({
        id: forge,
        change: {
          name: 'Forge',
          description: '',
          hue: 'neutral',
          scopes: ['artifact:render'],
          benchId: null,
        },
      });

      const listed = await assignments.listFor({
        workspaceId,
        agentProfileIds: [agentProfileId],
      });
      expect(listed.get(agentProfileId)).toEqual([
        { benchId: anvil, benchName: 'Anvil', isDefault: false },
      ]);
    });
  }
}
