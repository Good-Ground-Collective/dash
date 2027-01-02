import { expect, it } from 'vitest';

import { flightRulesPluginId } from '#src/benches/definitions/flight-rules-plugin/flight-rules-plugin.ts';
import type { NewTask } from '#src/tasks/contracts/task.ts';
import type { BenchTasksHarness } from '#src/tasks/__tests__/support/bench/bench-tasks-harness.ts';
import { MissionFixtures } from '#src/tasks/__tests__/support/missions/mission-fixtures.ts';
import type { CredentialRuns } from '#src/tasks/__tests__/support/run-credential-release/credential-runs.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

interface Subject {
  harness: BenchTasksHarness;
  runs: CredentialRuns;
}

const own = 'notes@acme';

const preparation = {
  kind: 'chat',
  preparationObjectiveId: MissionFixtures.ASKED.objectiveId,
} as const satisfies Partial<NewTask>;

/** Which plugins an agent's run lists, by whether it prepares an objective. */
export class PreparationRunCredentialCases {
  static define(subject: () => Subject): void {
    PreparationRunCredentialCases.listsFlightRules(subject);
    PreparationRunCredentialCases.leavesOtherTasks(subject);
  }

  private static listsFlightRules(subject: () => Subject): void {
    it.each([
      {
        profile: 'without it',
        plugins: [own],
        listed: [own, flightRulesPluginId],
      },
      {
        profile: 'with it',
        plugins: [flightRulesPluginId, own],
        listed: [flightRulesPluginId, own],
      },
    ])(
      'lists flight-rules once for a preparation chat of a profile $profile, which it leaves alone',
      async ({ plugins, listed }) => {
        const { harness, runs } = subject();
        const run = await runs.claimed({ plugins, changes: preparation });

        const answer = await runs.fetch(run);

        expect(answer.body).toMatchObject({ plugins: listed });
        await expect(
          harness.agentRuns.profiles.get({
            workspaceId: foundingWorkspaceId,
            id: run.agentId ?? '',
          }),
        ).resolves.toMatchObject({ plugins });
      },
    );
  }

  private static leavesOtherTasks(subject: () => Subject): void {
    it.each<{ task: string; changes: Partial<NewTask> }>([
      { task: 'research task', changes: {} },
      { task: 'plain chat', changes: { kind: 'chat' } },
      {
        task: 'mission',
        changes: { kind: 'chat', mission: MissionFixtures.ASKED },
      },
    ])('lists only the profile’s plugins for a $task', async ({ changes }) => {
      const { runs } = subject();
      const run = await runs.claimed({ plugins: [own], changes });

      const answer = await runs.fetch(run);

      expect(answer.body).toMatchObject({ plugins: [own] });
    });
  }
}
