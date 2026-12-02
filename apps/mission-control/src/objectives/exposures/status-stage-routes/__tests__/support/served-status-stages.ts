import type { InjectOptions } from 'fastify';

import {
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectivesHarness } from '#src/objectives/__tests__/support/objectives-harness.ts';

export const launchRefinement = {
  connectionId: ownedId,
  scopeNodeId: 'PVT_launch',
  statusName: 'Ready for Refinement',
};

/** `/objectives/status-stages` served over Acme’s Launch Project, whose epic and ticket both sit in “Ready for Refinement”. */
export class ServedStatusStages {
  private readonly running: ObjectivesHarness[] = [];

  /** Starts a harness that has read the Launch Project once. */
  async harness(): Promise<ObjectivesHarness> {
    const harness = new ObjectivesHarness();
    this.running.push(harness);
    const { epic, ticket } = ObjectivesFixtures;
    const status = {
      statusName: 'Ready for Refinement',
      stage: 'todo',
    } as const;
    harness.tracker.snapshot = {
      ...ObjectivesFixtures.snapshot(),
      epics: [epic({ externalId: 'E1', ...status })],
      tickets: [
        ticket({ externalId: 'T1', epicId: 'E1', position: 0, ...status }),
      ],
      activity: [],
    };
    await harness.sync();
    return harness;
  }

  async stop(): Promise<void> {
    await Promise.all(
      this.running.splice(0).map(async (harness) => harness.stop()),
    );
  }

  static async request(props: {
    harness: ObjectivesHarness;
    method: 'GET' | 'PUT' | 'DELETE';
    userId?: string;
    query?: Record<string, string>;
    body?: object;
  }) {
    const options: InjectOptions = {
      method: props.method,
      url: '/objectives/status-stages',
    };
    if (props.userId !== undefined) {
      options.headers = ObjectivesHarness.cookie(props.userId);
    }
    if (props.query !== undefined) {
      options.query = props.query;
    }
    if (props.body !== undefined) {
      options.payload = props.body;
    }
    return (await props.harness.start()).inject(options);
  }

  /** The stage of every stored epic, then every stored ticket. */
  static storedStages(harness: ObjectivesHarness): string[] {
    const records = harness.records.syncs.get(ownedId)?.records;
    return [
      ...(records?.epics ?? []).map(({ stage }) => stage),
      ...(records?.tickets ?? []).map(({ stage }) => stage),
    ];
  }
}
