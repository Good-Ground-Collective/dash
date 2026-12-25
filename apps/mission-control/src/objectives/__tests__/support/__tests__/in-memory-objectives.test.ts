import { describe } from 'vitest';

import { PlacementCases } from '#src/objectives/__tests__/support/cases/placement-cases.ts';
import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import {
  adaId,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

describe('InMemoryObjectiveRecords placements', () => {
  let records = new InMemoryObjectiveRecords();
  PlacementCases.register({
    label: 'in memory',
    skip: false,
    async reset() {
      records = new InMemoryObjectiveRecords().add({
        connectionId: ownedId,
        workspaceId: foundingWorkspaceId,
        provider: 'github',
        installationId: '42',
        account: { login: 'acme', kind: 'organization' },
        connectedBy: adaId,
        suspended: false,
        lastAttemptedAt: null,
        rateLimitedUntil: null,
      });
    },
    reader: () => records,
    writer: () => records,
  });
});
