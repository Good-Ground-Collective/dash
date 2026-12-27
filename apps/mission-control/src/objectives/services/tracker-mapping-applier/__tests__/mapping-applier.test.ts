import { describe, expect, it } from 'vitest';

import {
  ObjectivesFixtures,
  otherWorkspaceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import {
  type HeldMappedRow,
  InMemoryTrackerMappedRowRepository,
} from '#src/objectives/__tests__/support/tracker-mappings/in-memory-tracker-mapped-row-repository.ts';
import { InMemoryTrackerMappings } from '#src/objectives/__tests__/support/tracker-mappings/in-memory-tracker-mappings.ts';
import type { ObjectiveRecords } from '#src/objectives/contracts/objective-records.ts';
import type { TrackerMappingStage } from '#src/objectives/contracts/tracker-mappings/tracker-mappings.ts';
import { TrackedMappingApplier } from '#src/objectives/services/tracker-mapping-applier/mapping-applier.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const acme = {
  workspaceId: foundingWorkspaceId,
  provider: 'github',
  scopeKey: 'github:acme',
} as const;
/** SAFETY: the in-memory repositories never use the transaction. */
const transaction = {} as Transaction;

class Applying {
  readonly mappings = new InMemoryTrackerMappings();
  readonly rows = new InMemoryTrackerMappedRowRepository();
  readonly applier = new TrackedMappingApplier({
    mappings: this.mappings,
    rows: this.rows,
  });

  async place(stage: TrackerMappingStage, value: string): Promise<void> {
    const { id: mappingId } = await this.mappings.findOrCreate(acme);
    await this.mappings.setStage({
      mappingId,
      stage,
      source: 'label',
      values: [value],
    });
  }

  async apply(records: ObjectiveRecords): Promise<ObjectiveRecords> {
    return this.applier.apply({ workspaceId: foundingWorkspaceId, records });
  }

  async unmapped(): Promise<[string, number][]> {
    const listed = await this.mappings.list(acme);
    return listed.map(({ scopeKey, unmappedCount }) => [
      scopeKey,
      unmappedCount,
    ]);
  }
}

/** One read of Acme: an epic, three tickets in its scope and one in none. */
class Read {
  static records(): ObjectiveRecords {
    const { epic, ticket } = ObjectivesFixtures;
    const scopeKey = 'github:acme';
    return TrackerRecords.from({
      ...ObjectivesFixtures.snapshot(),
      epics: [
        epic({
          externalId: 'E1',
          scopeKey,
          labels: ['status:epic-only'],
          projectStatus: 'Done',
        }),
      ],
      tickets: [
        ticket({
          externalId: 'T1',
          epicId: 'E1',
          position: 0,
          scopeKey,
          labels: ['status:wip', 'bug'],
          projectStatus: 'Doing',
        }),
        ticket({
          externalId: 'T2',
          epicId: 'E1',
          position: 1,
          scopeKey,
          labels: ['Status: wip'],
          projectStatus: 'Doing',
        }),
        ticket({
          externalId: 'T3',
          epicId: 'E1',
          position: 2,
          scopeKey,
          state: 'closed',
          labels: ['status:wip'],
        }),
        ticket({
          externalId: 'T4',
          epicId: 'E1',
          position: 3,
          labels: ['status:wip'],
        }),
      ],
    });
  }
}

class SeenValues extends InMemoryTrackerMappings {
  readonly recorded: unknown[] = [];

  override async recordSeen(
    props: Parameters<InMemoryTrackerMappings['recordSeen']>[0],
  ): Promise<void> {
    this.recorded.push(...props.values);
  }
}

describe('TrackedMappingApplier on a read', () => {
  it('maps records that have a scope key and leaves the others', async () => {
    const applying = new Applying();
    await applying.place('review', 'status:wip');

    const applied = await applying.apply(Read.records());

    expect(applied.tickets.map(({ nodeId, stage }) => [nodeId, stage])).toEqual(
      [
        ['T1', 'review'],
        ['T2', 'doing'],
        ['T3', 'done'],
        ['T4', 'todo'],
      ],
    );
    expect(applied.epics[0]?.stage).toBe('done');
    expect(applied.initiatives).toEqual(Read.records().initiatives);
  });

  it('records status labels and Project Statuses with ticket counts, never made-up names', async () => {
    const mappings = new SeenValues();
    const applier = new TrackedMappingApplier({
      mappings,
      rows: new InMemoryTrackerMappedRowRepository(),
    });

    await applier.apply({
      workspaceId: foundingWorkspaceId,
      records: Read.records(),
    });

    expect(mappings.recorded).toEqual([
      { kind: 'label', value: 'status:epic-only', ticketCount: 0 },
      { kind: 'project_status', value: 'Done', ticketCount: 0 },
      { kind: 'label', value: 'status:wip', ticketCount: 2 },
      { kind: 'project_status', value: 'Doing', ticketCount: 2 },
      { kind: 'label', value: 'Status: wip', ticketCount: 1 },
    ]);
  });
});

describe('TrackedMappingApplier seen values', () => {
  it('records a Jira space’s status names under its own mapping', async () => {
    const mappings = new SeenValues();
    const applier = new TrackedMappingApplier({
      mappings,
      rows: new InMemoryTrackerMappedRowRepository(),
    });
    const read = Read.records();

    await applier.apply({
      workspaceId: foundingWorkspaceId,
      records: {
        ...read,
        epics: [],
        tickets: read.tickets.map((ticket) => ({
          ...ticket,
          scopeKey: 'jira:acme.atlassian.net/DL',
        })),
      },
    });

    expect(await mappings.list(acme)).toMatchObject([
      { provider: 'jira', scopeKey: 'jira:acme.atlassian.net/DL' },
    ]);
    expect(mappings.recorded).toEqual([
      { kind: 'status', value: 'To do', ticketCount: 3 },
      { kind: 'status', value: 'Done', ticketCount: 1 },
    ]);
  });

  it('counts values no row holds as unmapped', async () => {
    const applying = new Applying();
    await applying.place('review', 'status:wip');

    await applying.apply(Read.records());

    expect(await applying.unmapped()).toEqual([['github:acme', 4]]);
  });
});

describe('TrackedMappingApplier on a scope the tracker names', () => {
  it('keeps the latest name, and keeps it through a read that has none', async () => {
    const applying = new Applying();
    const read = (scopeNames?: Record<string, string>) =>
      applying.applier.apply({
        workspaceId: foundingWorkspaceId,
        records: Read.records(),
        scopeNames,
      });
    const names = async () =>
      (await applying.mappings.list(acme)).map(({ scopeName }) => scopeName);

    await read();
    expect(await names()).toEqual([null]);

    await read({ 'github:acme': 'Acme' });
    await read({ 'github:acme': 'Acme Inc' });
    await read();

    expect(await names()).toEqual(['Acme Inc']);
  });
});

describe('TrackedMappingApplier after a mapping change', () => {
  it('holds reads and moves the scope’s rows in its workspace only', async () => {
    const applying = new Applying();
    await applying.place('verification', 'status:wip');
    const row: HeldMappedRow = {
      level: 'ticket',
      connectionId: 'one',
      nodeId: 'T1',
      state: 'open',
      stage: 'todo',
      statusName: 'Open',
      statusCategory: null,
      statusLabels: ['status:wip'],
      projectStatus: null,
      workspaceId: foundingWorkspaceId,
      scopeKey: 'github:acme',
    };
    applying.rows.held.push(
      { ...row },
      { ...row, connectionId: 'two', level: 'epic' },
      { ...row, connectionId: 'three', workspaceId: otherWorkspaceId },
      { ...row, nodeId: 'T2', scopeKey: 'github:beta' },
    );

    await applying.applier.restage({
      workspaceId: foundingWorkspaceId,
      scopeKey: 'github:Acme',
      transaction,
    });

    expect(applying.rows.heldWorkspaces).toEqual([foundingWorkspaceId]);
    expect(applying.rows.held.map(({ stage }) => stage)).toEqual([
      'verification',
      'verification',
      'todo',
      'todo',
    ]);
  });

  it('does nothing for text that names no scope', async () => {
    const applying = new Applying();

    await applying.applier.restage({
      workspaceId: foundingWorkspaceId,
      scopeKey: 'acme',
      transaction,
    });

    expect(applying.rows.heldWorkspaces).toEqual([]);
  });
});
