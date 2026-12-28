import type { SandboxMark, TrackerSnapshot } from '@dash/integrations-core';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { ObjectiveRecordsDatabase } from '#src/objectives/__tests__/support/objective-records-database.ts';
import {
  fixedNow,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectiveHolding } from '#src/objectives/definitions/objective-holding/objective-holding.ts';
import { DrizzleTrackerMappedRowRepository } from '#src/objectives/repositories/tracker-mapped-rows/tracker-mapped-row-repository.ts';
import { DrizzleTrackerMappingRepository } from '#src/objectives/repositories/tracker-mappings/tracker-mapping-repository.ts';
import { TrackedMappingApplier } from '#src/objectives/services/tracker-mapping-applier/mapping-applier.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: ObjectiveRecordsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await ObjectiveRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_objective_sandbox_marks',
    });
  }
}, 60_000);

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

interface Marks {
  launch?: SandboxMark;
  epic?: SandboxMark;
  ticket?: SandboxMark;
}

class Marked {
  /** The fixtures, with nothing but the marks differing from one call to the next. */
  static snapshot(marks: Marks): TrackerSnapshot {
    const snapshot = ObjectivesFixtures.snapshot();
    const scoped = { scopeKey: 'github:acme', labels: ['status:wip'] };
    return {
      ...snapshot,
      initiatives: snapshot.initiatives.map((initiative) =>
        initiative.externalId === 'PVT_launch'
          ? { ...initiative, sandbox: marks.launch ?? null }
          : initiative,
      ),
      epics: snapshot.epics.map((epic) =>
        epic.externalId === 'E1'
          ? { ...epic, ...scoped, sandbox: marks.epic ?? null }
          : epic,
      ),
      tickets: snapshot.tickets.map((ticket) =>
        ticket.externalId === 'T2'
          ? { ...ticket, ...scoped, sandbox: marks.ticket ?? null }
          : ticket,
      ),
    };
  }

  static async sync(marks: Marks, minute: number): Promise<void> {
    await ObjectiveRecordsDatabase.required(store).writer.replace({
      workspaceId: foundingWorkspaceId,
      connectionId: ownedId,
      records: TrackerRecords.from(Marked.snapshot(marks)),
      truncated: false,
      droppedKeys: [],
      syncedAt: new Date(fixedNow.getTime() + minute * 60_000),
    });
  }

  /** The marks as the held objectives give them. */
  static async held() {
    const { reader } = ObjectiveRecordsDatabase.required(store);
    const connections = await reader.recordsFor({
      workspaceId: foundingWorkspaceId,
    });
    const launch = ObjectiveHolding.of(connections, 'PVT_launch');
    return {
      launch: launch?.sandbox,
      epic: ObjectiveHolding.of(connections, 'E1')?.sandbox,
      tickets: launch?.tickets
        .filter(({ epicNodeId }) => epicNodeId === 'E1')
        .map(({ sandbox }) => sandbox),
      connectionTicket: launch?.connectionTickets.find(
        ({ nodeId }) => nodeId === 'T2',
      )?.sandbox,
    };
  }
}

const marked = { launch: 'host', epic: 'container', ticket: 'host' } as const;

const held = {
  launch: 'host',
  epic: 'container',
  tickets: [null, 'host', null],
  connectionTicket: 'host',
};

const unmarked = {
  launch: null,
  epic: null,
  tickets: [null, null, null],
  connectionTicket: null,
};

describe.skipIf(databaseUrl === null)('stored sandbox marks', () => {
  it('gives the held objective its own mark and each ticket its own', async () => {
    await Marked.sync(marked, 0);

    await expect(Marked.held()).resolves.toEqual(held);
    await expect(
      ObjectiveRecordsDatabase.required(store).reader.detailFor({
        workspaceId: foundingWorkspaceId,
        nodeId: 'PVT_launch',
      }),
    ).resolves.toMatchObject({ sandbox: 'host' });
  });

  it('notices a mark added, changed and removed with nothing else differing', async () => {
    await Marked.sync({}, 0);
    await expect(Marked.held()).resolves.toEqual(unmarked);

    await Marked.sync(marked, 1);
    await expect(Marked.held()).resolves.toEqual(held);

    await Marked.sync(
      { launch: 'container', epic: 'host', ticket: 'container' },
      2,
    );
    await expect(Marked.held()).resolves.toMatchObject({
      launch: 'container',
      epic: 'host',
      connectionTicket: 'container',
    });

    await Marked.sync({}, 3);
    await expect(Marked.held()).resolves.toEqual(unmarked);
  });

  it('keeps the marks through a read’s mapping and a mapping applied again', async () => {
    const { database, writer } = ObjectiveRecordsDatabase.required(store);
    const applier = new TrackedMappingApplier({
      mappings: new DrizzleTrackerMappingRepository({ database }),
      rows: new DrizzleTrackerMappedRowRepository(),
    });
    await writer.replace({
      workspaceId: foundingWorkspaceId,
      connectionId: ownedId,
      records: await applier.apply({
        workspaceId: foundingWorkspaceId,
        records: TrackerRecords.from(Marked.snapshot(marked)),
      }),
      truncated: false,
      droppedKeys: [],
      syncedAt: fixedNow,
    });

    await database.system.transaction((transaction) =>
      applier.restage({
        workspaceId: foundingWorkspaceId,
        scopeKey: 'github:acme',
        transaction,
      }),
    );

    await expect(Marked.held()).resolves.toEqual(held);
  });
});
