import { describe, expect, it } from 'vitest';

import { InMemoryRateLimitPauses } from '#src/connections/__tests__/support/in-memory-rate-limit-pauses.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import { InMemoryObjectiveOrphans } from '#src/objectives/__tests__/support/in-memory-objective-orphans.ts';
import { InMemoryStatusStages } from '#src/objectives/__tests__/support/status-stages/in-memory-status-stages.ts';
import { ObjectiveReconcileNotRegisteredError } from '#src/objectives/errors.ts';
import { TrackedObjectiveOrphans } from '#src/objectives/services/objective-orphans/objective-orphans.ts';
import { TrackedStatusStageOverrides } from '#src/objectives/services/status-stage-overrides/status-stage-overrides.ts';
import { LiveObjectiveSyncAnnouncer } from '#src/objectives/services/objective-sync-announcer/objective-sync-announcer.ts';
import { TrackedObjectiveReconcile } from '#src/objectives/services/objective-reconcile/objective-reconcile.ts';
import { ObjectiveReconcileWorkflows } from '#src/objectives/services/objective-reconcile-workflows/objective-reconcile-workflows.ts';

describe('ObjectiveReconcileWorkflows', () => {
  const records = new InMemoryObjectiveRecords();
  const workflows = new ObjectiveReconcileWorkflows({
    reconcile: new TrackedObjectiveReconcile({
      trackers: [],
      reader: records,
      writer: records,
      pauses: new InMemoryRateLimitPauses(),
      statusStageOverrides: new TrackedStatusStageOverrides({
        statusStages: new InMemoryStatusStages({ records }),
      }),
      ticketPriorities: { apply: async (props) => props.records },
    }),
    orphans: new TrackedObjectiveOrphans({
      orphans: new InMemoryObjectiveOrphans(),
    }),
    announcer: new LiveObjectiveSyncAnnouncer({
      liveEvents: new InProcessLiveEvents(),
      syncStates: records,
      pauses: new InMemoryRateLimitPauses(),
    }),
  });

  it('refuses to activate before its workflows are registered', async () => {
    await expect(workflows.activate()).rejects.toThrow(
      ObjectiveReconcileNotRegisteredError,
    );
  });

  it('refuses to start a workspace’s read before its workflows are registered', async () => {
    await expect(
      workflows.syncWorkspace({ workspaceId: 'some-workspace' }),
    ).rejects.toThrow(ObjectiveReconcileNotRegisteredError);
  });
});
