import { expect } from 'vitest';

import {
  adaId,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import type { ObjectivesHarness } from '#src/objectives/__tests__/support/objectives-harness.ts';
import { Served } from '#src/objectives/__tests__/support/served-objectives.ts';
import {
  type ObjectiveDetailReport,
  objectiveDetailSchema,
} from '#src/objectives/contracts/objective-detail.ts';
import {
  type ObjectiveResponse,
  type Objectives,
} from '#src/objectives/contracts/objectives.ts';

/** What the objective routes answer the iOS app's tests with: Ada's acme objectives, with an epic in no initiative, progress of every source, and a later sync that failed. */
export class IosObjectiveScenarios {
  static async listing(harness: ObjectivesHarness): Promise<Objectives> {
    return Served.objectives(harness);
  }

  static async initiative(
    harness: ObjectivesHarness,
  ): Promise<ObjectiveResponse> {
    return Served.found(harness, 'PVT_launch');
  }

  static async epic(harness: ObjectivesHarness): Promise<ObjectiveResponse> {
    return Served.found(harness, 'E1');
  }

  static async profile(
    harness: ObjectivesHarness,
    id: string,
  ): Promise<ObjectiveDetailReport> {
    const response = await Served.detail(harness, id);
    expect(response.statusCode).toBe(200);
    return objectiveDetailSchema.parse(response.json());
  }

  static async harness(): Promise<ObjectivesHarness> {
    const harness = await Served.synced();
    const snapshot = ObjectivesFixtures.snapshot();
    harness.tracker.snapshot = {
      ...snapshot,
      epics: [
        ...snapshot.epics,
        ObjectivesFixtures.epic({
          externalId: 'E4',
          title: 'Retire the old importer',
          initiativeIds: [],
        }),
      ],
      tickets: [
        ...snapshot.tickets,
        ObjectivesFixtures.ticket({
          externalId: 'T5',
          epicId: 'E4',
          position: 0,
          assignees: ['ada'],
        }),
      ],
    };
    await harness.sync();

    const overlay = await Served.patch(harness, 'PVT_docs', {
      manualProgress: 40,
      priority: 'P3',
      dueDate: '2027-02-01',
    });
    expect(overlay.statusCode).toBe(200);

    harness.tracker.failure = Object.assign(new Error('Bad credentials'), {
      status: 401,
    });
    await harness.module.reconcile.syncConnection({ connectionId: ownedId });

    const [connection] = (await Served.objectives(harness, '', adaId))
      .connections;
    expect(connection?.lastError).not.toBeNull();
    return harness;
  }
}
