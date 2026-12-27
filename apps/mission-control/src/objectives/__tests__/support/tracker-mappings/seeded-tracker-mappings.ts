import { z } from 'zod';

import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import {
  ownedId,
  personalId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectivesHarness } from '#src/objectives/__tests__/support/objectives-harness.ts';
import type { HeldMappedRow } from '#src/objectives/__tests__/support/tracker-mappings/in-memory-tracker-mapped-row-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const seededTrackerMappingsPropsSchema = z.object({
  harness: z.custom<ObjectivesHarness>().optional(),
});

/**
 * The founding workspace's mappings of the acme organization and the NBND space, with values
 * reads have met, and acme tickets stored on two connections. Every live event is kept.
 */
export class SeededTrackerMappings {
  readonly harness: ObjectivesHarness;
  readonly events: LiveEvent[] = [];
  acmeId = '';
  spaceId = '';

  constructor(props: z.input<typeof seededTrackerMappingsPropsSchema> = {}) {
    this.harness =
      seededTrackerMappingsPropsSchema.parse(props).harness ??
      new ObjectivesHarness();
    this.harness.liveEvents.subscribe((event) => this.events.push(event));
  }

  async seed(): Promise<this> {
    await this.seedAcme();
    await this.seedSpace();
    this.harness.mappedRows.held.push(
      SeededTrackerMappings.row({ connectionId: ownedId, nodeId: 'T1' }),
      SeededTrackerMappings.row({ connectionId: ownedId, nodeId: 'T2' }),
      SeededTrackerMappings.row({ connectionId: personalId, nodeId: 'T3' }),
    );
    return this;
  }

  /** The connections each `objectives.synced` event named, in order. */
  syncedConnections(): unknown[] {
    return this.events
      .filter(({ type }) => type === 'objectives.synced')
      .map(({ data }) => data);
  }

  stages(): string[] {
    return this.harness.mappedRows.held.map(({ stage }) => stage);
  }

  private async seedAcme(): Promise<void> {
    const mappings = this.harness.trackerMappings;
    const { id } = await mappings.findOrCreate({
      workspaceId: foundingWorkspaceId,
      provider: 'github',
      scopeKey: 'github:acme',
    });
    await mappings.recordSeen({
      mappingId: id,
      values: [
        { kind: 'label', value: 'status:wip', ticketCount: 3 },
        { kind: 'project_status', value: 'In Progress', ticketCount: 2 },
      ],
    });
    this.acmeId = id;
    this.harness.scopeCatalog.covered.set('github:acme', {
      title: 'Acme',
      projectCount: 2,
      repositoryCount: 4,
      connectionIds: [ownedId],
    });
  }

  private async seedSpace(): Promise<void> {
    const mappings = this.harness.trackerMappings;
    const { id } = await mappings.findOrCreate({
      workspaceId: foundingWorkspaceId,
      provider: 'jira',
      scopeKey: 'jira:acme.atlassian.net/NBND',
    });
    await mappings.recordSeen({
      mappingId: id,
      values: [
        { kind: 'status', value: 'Blocked', ticketCount: 1 },
        { kind: 'priority', value: 'High', ticketCount: 5 },
        { kind: 'priority', value: 'Someday', ticketCount: 2 },
      ],
    });
    this.spaceId = id;
  }

  private static row(props: {
    connectionId: string;
    nodeId: string;
  }): HeldMappedRow {
    return {
      ...props,
      workspaceId: foundingWorkspaceId,
      scopeKey: 'github:acme',
      level: 'ticket',
      state: 'open',
      stage: 'todo',
      statusName: 'Open',
      statusCategory: null,
      statusLabels: ['status:wip'],
      projectStatus: null,
    };
  }
}
