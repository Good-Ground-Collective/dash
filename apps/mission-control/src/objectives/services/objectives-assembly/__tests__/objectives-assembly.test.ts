import { describe, expect, it } from 'vitest';

import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import {
  fixedNow,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import type { ConnectionObjectives } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import { ObjectivesAssembly } from '#src/objectives/services/objectives-assembly/objectives-assembly.ts';

const jiraConnection: ConnectionObjectives = {
  connectionId: ownedId,
  provider: 'jira',
  accountLogin: 'acme',
  site: null,
  lastSyncedAt: fixedNow.toISOString(),
  lastAttemptedAt: fixedNow.toISOString(),
  lastError: null,
  truncated: false,
  droppedKeys: [],
  records: InMemoryObjectiveRecords.readOf(ObjectivesFixtures.snapshot()),
};

describe('ObjectivesAssembly', () => {
  const assembled = ObjectivesAssembly.assemble({
    connections: ObjectivesAssembly.overlaid({
      connections: [jiraConnection],
      overlays: new Map(),
    }),
    statuses: ['active', 'parked', 'done'],
    now: fixedNow,
  });

  it('names the connection entry with its own provider', () => {
    expect(assembled.connections).toHaveLength(1);
    expect(assembled.connections[0]?.provider).toBe('jira');
  });

  it('carries the connection provider on every initiative and epic', () => {
    const epics = assembled.initiatives.flatMap(({ epics: own }) => own);

    expect(assembled.initiatives.length).toBeGreaterThan(0);
    expect(epics.length).toBeGreaterThan(0);
    expect(assembled.initiatives.map(({ provider }) => provider)).toEqual(
      assembled.initiatives.map(() => 'jira'),
    );
    expect(epics.map(({ provider }) => provider)).toEqual(
      epics.map(() => 'jira'),
    );
  });
});
