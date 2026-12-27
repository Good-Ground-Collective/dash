import { randomUUID } from 'node:crypto';

import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import { ObjectivesFixtures } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** An epic or initiative the tracker holds: its node id, its URL, and whether it is closed. */
export interface TrackedMission {
  nodeId: string;
  url: string;
  closed?: boolean;
}

/** An epic placed in an initiative, by node id. */
export interface TrackedPlacement {
  initiativeNodeId: string;
  epicNodeId: string;
}

/** The epic and initiative URLs the recall tests share. */
export const recallUrls = {
  epic: 'https://github.com/example/widgets/issues/979',
  otherEpic: 'https://github.com/example/widgets/issues/980',
  initiative: 'https://github.com/orgs/example/projects/5',
  otherInitiative: 'https://github.com/orgs/example/projects/6',
} as const;

/** A person's connection whose tracker reads can be replaced, as each sync replaces them. */
export class RecallTracker {
  private readonly connectionId = randomUUID();
  private readonly records: InMemoryObjectiveRecords;
  private reads = 0;

  constructor(props: {
    records: InMemoryObjectiveRecords;
    connectedBy: string;
    workspaceId?: string;
  }) {
    this.records = props.records;
    props.records.add(
      ObjectivesFixtures.target({
        connectionId: this.connectionId,
        connectedBy: props.connectedBy,
        workspaceId: props.workspaceId ?? foundingWorkspaceId,
      }),
    );
  }

  /** Replaces what the connection read with these initiatives, epics and placements. */
  async read(props: {
    initiatives?: TrackedMission[];
    epics?: TrackedMission[];
    placements?: TrackedPlacement[];
  }): Promise<void> {
    const record = ({ nodeId, url, closed }: TrackedMission) => ({
      nodeId,
      title: `Objective ${nodeId}`,
      url,
      state: closed === true ? ('closed' as const) : ('open' as const),
      statusName: closed === true ? 'Done' : 'Open',
      stage: closed === true ? ('done' as const) : ('todo' as const),
      priority: null,
      lastActivityAt: '2026-12-01T00:00:00Z',
      dueDate: null,
      scopeKey: null,
      statusLabels: null,
      projectStatus: null,
      statusCategory: null,
    });
    this.reads += 1;
    await this.records.replace({
      connectionId: this.connectionId,
      records: {
        ...InMemoryObjectiveRecords.empty(),
        initiatives: (props.initiatives ?? []).map(record),
        epics: (props.epics ?? []).map(record),
        placements: props.placements ?? [],
      },
      truncated: false,
      droppedKeys: [],
      syncedAt: new Date(Date.UTC(2026, 11, 1, 0, 0, this.reads)),
    });
  }
}
