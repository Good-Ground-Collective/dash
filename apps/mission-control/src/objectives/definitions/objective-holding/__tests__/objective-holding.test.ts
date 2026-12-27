import { describe, expect, it } from 'vitest';

import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import {
  ObjectivesFixtures,
  ownedId,
  personalId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import type { SandboxMark } from '@dash/integrations-core';
import { ObjectiveHolding } from '#src/objectives/definitions/objective-holding/objective-holding.ts';

class Held {
  /** A connection's copy of the fixtures, with Launch marked `launch`. */
  static connection(connectionId: string, launch: SandboxMark | null) {
    const snapshot = ObjectivesFixtures.snapshot();
    return {
      connectionId,
      provider: 'github',
      accountLogin: 'acme',
      site: null,
      lastSyncedAt: null,
      lastAttemptedAt: '2026-11-26T12:00:00.000Z',
      lastError: null,
      truncated: false,
      droppedKeys: [],
      records: InMemoryObjectiveRecords.readOf({
        ...snapshot,
        initiatives: snapshot.initiatives.map((initiative) =>
          initiative.externalId === 'PVT_launch'
            ? { ...initiative, sandbox: launch }
            : initiative,
        ),
      }),
    };
  }
}

describe('ObjectiveHolding sandbox marks', () => {
  it('takes the objective’s mark from the connection it takes the objective from', () => {
    const held = ObjectiveHolding.of(
      [Held.connection(ownedId, null), Held.connection(personalId, 'host')],
      'PVT_launch',
    );

    expect(held).toMatchObject({ connectionId: ownedId, sandbox: null });
  });

  it('gives a marked objective its mark, apart from its epics’', () => {
    const connections = [Held.connection(ownedId, 'host')];

    expect(ObjectiveHolding.of(connections, 'PVT_launch')?.sandbox).toBe(
      'host',
    );
    expect(ObjectiveHolding.of(connections, 'E1')?.sandbox).toBeNull();
  });

  it('holds an initiative’s epics with their marks, and none for an epic', () => {
    const connection = Held.connection(ownedId, null);
    const marked = {
      ...connection,
      records: {
        ...connection.records,
        sandboxMarks: [{ nodeId: 'E1', sandbox: 'host' as const }],
      },
    };

    const initiative = ObjectiveHolding.of([marked], 'PVT_launch');

    expect(initiative?.epics).toContainEqual({
      nodeId: 'E1',
      title: 'Epic E1',
      url: 'https://github.com/acme/app/issues/E1',
      state: 'open',
      sandbox: 'host',
    });
    expect(initiative?.title).toBe('Launch');
    expect(ObjectiveHolding.of([marked], 'E1')?.epics).toEqual([]);
  });
});
