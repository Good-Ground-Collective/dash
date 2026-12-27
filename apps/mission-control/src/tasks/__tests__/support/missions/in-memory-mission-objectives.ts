import { z } from 'zod';

import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import { taskObjectives } from '#src/tasks/__tests__/support/in-memory-objective-links.ts';
import type { MissionObjective } from '#src/tasks/missions/contracts/mission-objective.ts';
import { ProposedMissionFixtures } from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import type { MissionObjectives } from '#src/tasks/missions/services/mission-objectives/mission-objectives.ts';

const inMemoryMissionObjectivesPropsSchema = z.object({
  visibleTo: z.custom<() => string>(),
});

/** What the task tests' objectives hold: each an open ticket with no mark, until a test marks it. */
export class InMemoryMissionObjectives implements MissionObjectives {
  private readonly visibleTo: () => string;
  private readonly changes = new Map<string, Partial<MissionObjective>>();

  constructor(props: z.input<typeof inMemoryMissionObjectivesPropsSchema>) {
    this.visibleTo =
      inMemoryMissionObjectivesPropsSchema.parse(props).visibleTo;
  }

  /** Lays `changes` over what the objective holds, as a later tracker sync would. */
  store(objectiveId: string, changes: Partial<MissionObjective>): void {
    this.changes.set(objectiveId, changes);
  }

  async find(props: {
    workspaceId: string;
    id: string;
  }): Promise<MissionObjective> {
    const known = Object.values<string>(taskObjectives).includes(props.id);
    if (
      !known ||
      props.id === taskObjectives.unseen ||
      props.workspaceId !== this.visibleTo()
    ) {
      throw new ObjectiveNotFoundError({ id: props.id });
    }
    return ProposedMissionFixtures.objective({
      id: props.id,
      ...this.changes.get(props.id),
    });
  }
}
