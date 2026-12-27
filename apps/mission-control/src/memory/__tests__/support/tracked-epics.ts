import { randomUUID } from 'node:crypto';

import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import { ObjectivesFixtures } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** The epic the note tests track as `epicNode`; its notes are filed under `example/widgets` epic 979. */
export const trackedEpicUrl = 'https://github.com/example/widgets/issues/979';

/** Puts epics into the objective records the note tests read. */
export class TrackedEpics {
  /** Adds a GitHub connection `connectedBy` made that has read one epic, `nodeId` at `url`, `open` unless it is `closed`. */
  static async add(props: {
    records: InMemoryObjectiveRecords;
    connectedBy: string;
    workspaceId?: string;
    nodeId?: string;
    url?: string;
    state?: 'open' | 'closed';
  }): Promise<void> {
    const connectionId = randomUUID();
    props.records.add(
      ObjectivesFixtures.target({
        connectionId,
        provider: 'github',
        connectedBy: props.connectedBy,
        workspaceId: props.workspaceId ?? foundingWorkspaceId,
      }),
    );
    await props.records.replace({
      connectionId,
      records: {
        ...InMemoryObjectiveRecords.empty(),
        epics: [
          {
            nodeId: props.nodeId ?? 'epicNode',
            title: 'Epic',
            url: props.url ?? trackedEpicUrl,
            state: props.state ?? 'open',
            statusName: 'Open',
            stage: 'todo',
            priority: null,
            lastActivityAt: '2026-12-01T00:00:00Z',
            dueDate: null,
            scopeKey: null,
            statusLabels: null,
            projectStatus: null,
            statusCategory: null,
          },
        ],
      },
      truncated: false,
      droppedKeys: [],
      syncedAt: new Date('2026-12-01T00:00:00Z'),
    });
  }
}
