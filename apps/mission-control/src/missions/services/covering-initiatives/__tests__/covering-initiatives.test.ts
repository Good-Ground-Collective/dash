import { describe, expect, it } from 'vitest';

import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import { CoveringInitiatives } from '#src/missions/services/covering-initiatives/covering-initiatives.ts';
import {
  ObjectivesFixtures,
  ownedId,
  personalId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import type { ConnectionObjectives } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';

class Placed {
  /** A GitHub connection whose one initiative holds epic `E1`. */
  static connection(props: {
    connectionId: string;
    initiativeId: string;
    url: string;
  }): ConnectionObjectives {
    const { connectionId, initiativeId, url } = props;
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
        ...ObjectivesFixtures.snapshot(),
        initiatives: [
          ObjectivesFixtures.initiative({
            externalId: initiativeId,
            title: `Initiative ${initiativeId}`,
            url,
          }),
        ],
        epics: [
          ObjectivesFixtures.epic({
            externalId: 'E1',
            initiativeIds: [initiativeId],
          }),
        ],
        tickets: [],
      }),
    };
  }
}

describe('CoveringInitiatives', () => {
  it('leaves out a placing initiative whose URL has no mission scope', () => {
    const connections = [
      Placed.connection({
        connectionId: ownedId,
        initiativeId: 'PVT_launch',
        url: 'https://github.com/acme/app/issues/1',
      }),
    ];

    expect(CoveringInitiatives.of({ connections, epicId: 'E1' })).toEqual([]);
  });

  it('gives the placing initiatives of every connection', () => {
    const connections = [
      Placed.connection({
        connectionId: ownedId,
        initiativeId: 'PVT_launch',
        url: 'https://github.com/orgs/acme/projects/1',
      }),
      Placed.connection({
        connectionId: personalId,
        initiativeId: 'PVT_billing',
        url: 'https://github.com/orgs/acme/projects/2',
      }),
    ];

    expect(
      CoveringInitiatives.of({ connections, epicId: 'E1' }).map(
        ({ initiative }) => initiative.id,
      ),
    ).toEqual(['PVT_launch', 'PVT_billing']);
  });

  it('gives none for an initiative', () => {
    const connections = [
      Placed.connection({
        connectionId: ownedId,
        initiativeId: 'PVT_launch',
        url: 'https://github.com/orgs/acme/projects/1',
      }),
    ];

    expect(
      CoveringInitiatives.of({ connections, epicId: 'PVT_launch' }),
    ).toEqual([]);
  });
});
