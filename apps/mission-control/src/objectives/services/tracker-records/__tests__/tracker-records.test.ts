import { describe, expect, it } from 'vitest';

import { ObjectivesFixtures } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';

describe('TrackerRecords', () => {
  it('places each epic in the initiatives read, and keeps tickets in order', () => {
    const records = TrackerRecords.from(ObjectivesFixtures.snapshot());

    expect(records.placements).toEqual([
      { initiativeNodeId: 'PVT_launch', epicNodeId: 'E1' },
      { initiativeNodeId: 'PVT_launch', epicNodeId: 'E2' },
      { initiativeNodeId: 'PVT_launch', epicNodeId: 'E3' },
    ]);
    expect(
      records.tickets
        .filter(({ epicNodeId }) => epicNodeId === 'E1')
        .map(({ nodeId, position }) => [nodeId, position]),
    ).toEqual([
      ['T1', 0],
      ['T2', 1],
      ['T3', 2],
    ]);
  });

  it('drops epics outside every initiative read, with their tickets and activity', () => {
    const snapshot = ObjectivesFixtures.snapshot();
    const records = TrackerRecords.from({
      ...snapshot,
      epics: snapshot.epics.map((epic) =>
        epic.externalId === 'E1'
          ? { ...epic, initiativeIds: ['PVT_gone'] }
          : epic,
      ),
    });

    expect(records.epics.map(({ nodeId }) => nodeId)).toEqual(['E2', 'E3']);
    expect(records.tickets.map(({ nodeId }) => nodeId)).toEqual(['T4']);
    expect(records.activity).toEqual([]);
  });

  it('keeps an epic that sits in no initiative, with its tickets, and places it nowhere', () => {
    const snapshot = ObjectivesFixtures.snapshot();
    const records = TrackerRecords.from({
      ...snapshot,
      epics: snapshot.epics.map((epic) =>
        epic.externalId === 'E1' ? { ...epic, initiativeIds: [] } : epic,
      ),
    });

    expect(records.epics.map(({ nodeId }) => nodeId)).toEqual([
      'E1',
      'E2',
      'E3',
    ]);
    expect(
      records.placements.map(({ epicNodeId }) => epicNodeId),
    ).not.toContain('E1');
    expect(
      records.tickets.filter(({ epicNodeId }) => epicNodeId === 'E1'),
    ).toHaveLength(3);
  });
});

describe('TrackerRecords dependencies', () => {
  it('keeps only the edges whose two tickets are both stored', () => {
    const snapshot = ObjectivesFixtures.snapshot();
    const records = TrackerRecords.from({
      ...snapshot,
      tickets: snapshot.tickets.map((ticket) =>
        ticket.externalId === 'T1'
          ? { ...ticket, blockedByIds: ['T4', 'I_elsewhere'] }
          : ticket,
      ),
    });

    expect(records.dependencies).toEqual([
      { ticketNodeId: 'T1', blockedByNodeId: 'T4' },
    ]);
  });
});

describe('TrackerRecords details', () => {
  it('keeps each initiative’s and epic’s description and engineer apart from its tracked fields', () => {
    const records = TrackerRecords.from(ObjectivesFixtures.snapshot());

    expect(records.details).toHaveLength(7);
    expect(
      records.details.find(({ nodeId }) => nodeId === 'PVT_launch'),
    ).toEqual({
      nodeId: 'PVT_launch',
      level: 'initiative',
      description: '## Launch\n\nShip the new billing flow.',
      engineer: null,
      sandbox: null,
    });
    expect(records.details.find(({ nodeId }) => nodeId === 'E1')).toEqual({
      nodeId: 'E1',
      level: 'epic',
      description: null,
      engineer: {
        name: 'Grace Hopper',
        avatarUrl: 'https://avatars.example.test/grace.png',
        source: 'jira-idea',
        inherited: true,
      },
      sandbox: null,
    });
  });

  it('leaves out the detail of an epic it drops', () => {
    const snapshot = ObjectivesFixtures.snapshot();
    const records = TrackerRecords.from({
      ...snapshot,
      epics: snapshot.epics.map((epic) =>
        epic.externalId === 'E1'
          ? { ...epic, initiativeIds: ['PVT_gone'] }
          : epic,
      ),
    });

    expect(records.details.map(({ nodeId }) => nodeId)).not.toContain('E1');
  });
});

describe('TrackerRecords ticket due date and priority value', () => {
  it('stores both as read, with no value when the tracker reports none', () => {
    const { epic, ticket } = ObjectivesFixtures;

    const { tickets } = TrackerRecords.from({
      initiatives: [],
      epics: [epic({ externalId: 'E1', initiativeIds: [] })],
      tickets: [
        ticket({
          externalId: 'T1',
          epicId: 'E1',
          position: 0,
          dueDate: '2026-12-31',
          priorityRaw: 'Sev 1',
          priorityFieldId: 'customfield_1',
        }),
        ticket({ externalId: 'T2', epicId: 'E1', position: 1 }),
      ],
      activity: [],
      truncated: false,
    });

    expect(
      tickets.map(({ dueDate, priorityRaw, priorityFieldId }) => [
        dueDate,
        priorityRaw,
        priorityFieldId,
      ]),
    ).toEqual([
      ['2026-12-31', 'Sev 1', 'customfield_1'],
      [null, null, null],
    ]);
  });
});

describe('TrackerRecords mapping inputs', () => {
  it('stores a record’s scope, label names, raw Project Status and status category', () => {
    const inputs = {
      scopeKey: 'github:other-org',
      labels: ['status:in-review', 'Bug'],
      projectStatus: 'Ready for QA',
      statusCategory: 'indeterminate' as const,
    };
    const { epic, initiative, ticket } = ObjectivesFixtures;

    const stored = TrackerRecords.from({
      initiatives: [
        initiative({ externalId: 'PVT_launch', title: 'Launch', ...inputs }),
      ],
      epics: [epic({ externalId: 'E1', ...inputs })],
      tickets: [
        ticket({ externalId: 'T1', epicId: 'E1', position: 0, ...inputs }),
      ],
      activity: [],
      truncated: false,
    });

    for (const [record] of [stored.initiatives, stored.epics, stored.tickets]) {
      expect(record).toMatchObject({
        scopeKey: 'github:other-org',
        statusLabels: ['status:in-review', 'Bug'],
        projectStatus: 'Ready for QA',
        statusCategory: 'indeterminate',
      });
    }
  });
});

describe('TrackerRecords sandbox marks', () => {
  it('records each mark read, and null where the read gave none', () => {
    const snapshot = ObjectivesFixtures.snapshot();
    const records = TrackerRecords.from({
      ...snapshot,
      epics: snapshot.epics.map((epic) =>
        epic.externalId === 'E1' ? { ...epic, sandbox: 'host' } : epic,
      ),
      tickets: snapshot.tickets.map((ticket) =>
        ticket.externalId === 'T1'
          ? { ...ticket, sandbox: 'container' }
          : ticket,
      ),
    });

    expect(
      records.details
        .filter(({ nodeId }) => ['E1', 'E2'].includes(nodeId))
        .map(({ nodeId, sandbox }) => [nodeId, sandbox]),
    ).toEqual([
      ['E1', 'host'],
      ['E2', null],
    ]);
    expect(records.tickets.slice(0, 2).map(({ sandbox }) => sandbox)).toEqual([
      'container',
      null,
    ]);
  });
});
