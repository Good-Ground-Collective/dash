import type { Epic, Ticket } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { ObjectivesFixtures } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { StatusScopedRecords } from '#src/objectives/services/status-stage-overrides/status-scoped-records.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';

const refinement = {
  statusName: 'Ready for Refinement',
  stage: 'todo',
} as const;
const signOff = { statusName: 'Awaiting Sign-off', stage: 'todo' } as const;

class Records {
  /** Two GitHub Projects, each with one epic and one ticket in the status `epicStatus` and `ticketStatus`. */
  static twoProjects(props: {
    epicStatus: Pick<Epic, 'statusName' | 'stage'>;
    ticketStatus: Pick<Ticket, 'statusName' | 'stage'>;
  }) {
    const { initiative, epic, ticket } = ObjectivesFixtures;
    return TrackerRecords.from({
      initiatives: [
        initiative({ externalId: 'PVT_north', title: 'North' }),
        initiative({ externalId: 'PVT_south', title: 'South' }),
      ],
      epics: [
        epic({
          externalId: 'E_north',
          initiativeIds: ['PVT_north'],
          ...props.epicStatus,
        }),
        epic({
          externalId: 'E_south',
          initiativeIds: ['PVT_south'],
          ...props.epicStatus,
        }),
      ],
      tickets: [
        ticket({
          externalId: 'T_north',
          epicId: 'E_north',
          position: 0,
          ...props.ticketStatus,
        }),
        ticket({
          externalId: 'T_south',
          epicId: 'E_south',
          position: 0,
          ...props.ticketStatus,
        }),
        ticket({
          externalId: 'T_closed',
          epicId: 'E_north',
          position: 1,
          state: 'closed',
          ...props.ticketStatus,
        }),
      ],
      activity: [],
      truncated: false,
    });
  }
}

describe('StatusScopedRecords seen statuses', () => {
  it('files a GitHub Project’s open epics and tickets under the Project and leaves out the Project and closed issues', () => {
    const scoped = new StatusScopedRecords({
      provider: 'github',
      records: Records.twoProjects({
        epicStatus: refinement,
        ticketStatus: signOff,
      }),
    });

    expect(scoped.statuses()).toEqual([
      {
        scopeNodeId: 'PVT_north',
        statusName: 'Ready for Refinement',
        defaultStage: 'todo',
      },
      {
        scopeNodeId: 'PVT_south',
        statusName: 'Ready for Refinement',
        defaultStage: 'todo',
      },
      {
        scopeNodeId: 'PVT_north',
        statusName: 'Awaiting Sign-off',
        defaultStage: 'todo',
      },
      {
        scopeNodeId: 'PVT_south',
        statusName: 'Awaiting Sign-off',
        defaultStage: 'todo',
      },
    ]);
  });
});

describe('StatusScopedRecords restaging by Project', () => {
  it('moves a status to the stage chosen for its own Project only', () => {
    const records = Records.twoProjects({
      epicStatus: refinement,
      ticketStatus: signOff,
    });

    const restaged = new StatusScopedRecords({
      provider: 'github',
      records,
    }).withOverrides([
      {
        scopeNodeId: 'PVT_north',
        statusName: 'Ready for Refinement',
        stage: 'review',
      },
      {
        scopeNodeId: 'PVT_south',
        statusName: 'Awaiting Sign-off',
        stage: 'doing',
      },
    ]);

    expect(restaged.epics.map(({ nodeId, stage }) => [nodeId, stage])).toEqual([
      ['E_north', 'review'],
      ['E_south', 'todo'],
    ]);
    expect(
      restaged.tickets.map(({ nodeId, stage }) => [nodeId, stage]),
    ).toEqual([
      ['T_north', 'todo'],
      ['T_south', 'doing'],
      ['T_closed', 'todo'],
    ]);
    expect(restaged.initiatives.map(({ stage }) => stage)).toEqual([
      'todo',
      'todo',
    ]);
  });
});

describe('StatusScopedRecords record fields', () => {
  it('keeps every other field of a record when it moves the stage', () => {
    const records = Records.twoProjects({
      epicStatus: refinement,
      ticketStatus: signOff,
    });

    const [moved] = new StatusScopedRecords({
      provider: 'github',
      records,
    }).withOverrides([
      {
        scopeNodeId: 'PVT_north',
        statusName: 'Ready for Refinement',
        stage: 'wont_do',
      },
    ]).epics;

    expect(moved).toEqual({ ...records.epics[0], stage: 'wont_do' });
  });
});

describe('StatusScopedRecords for an epic in several Projects', () => {
  const { initiative, epic, ticket } = ObjectivesFixtures;
  const records = TrackerRecords.from({
    initiatives: [
      initiative({ externalId: 'PVT_north', title: 'North' }),
      initiative({ externalId: 'PVT_south', title: 'South' }),
    ],
    epics: [
      epic({
        externalId: 'E_shared',
        initiativeIds: ['PVT_north', 'PVT_south'],
        ...refinement,
      }),
    ],
    tickets: [
      ticket({
        externalId: 'T_shared',
        epicId: 'E_shared',
        position: 0,
        ...refinement,
      }),
    ],
    activity: [],
    truncated: false,
  });
  const scoped = new StatusScopedRecords({ provider: 'github', records });

  it('files the epic and its tickets under the first Project only', () => {
    expect(scoped.statuses()).toEqual([
      {
        scopeNodeId: 'PVT_north',
        statusName: 'Ready for Refinement',
        defaultStage: 'todo',
      },
    ]);
  });

  it('restages them for a choice on the first Project and ignores one on the other', () => {
    const choice = (scopeNodeId: string) => [
      {
        scopeNodeId,
        statusName: 'Ready for Refinement',
        stage: 'done' as const,
      },
    ];

    const north = scoped.withOverrides(choice('PVT_north'));
    const south = scoped.withOverrides(choice('PVT_south'));

    expect([north.epics[0]?.stage, north.tickets[0]?.stage]).toEqual([
      'done',
      'done',
    ]);
    expect([south.epics[0]?.stage, south.tickets[0]?.stage]).toEqual([
      'todo',
      'todo',
    ]);
  });
});

describe('StatusScopedRecords on a Jira site', () => {
  it('maps a Jira site’s initiatives, epics and tickets by one list for the whole site', () => {
    const records = Records.twoProjects({
      epicStatus: refinement,
      ticketStatus: refinement,
    });
    const scoped = new StatusScopedRecords({ provider: 'jira', records });

    expect(scoped.statuses()).toEqual([
      { scopeNodeId: '', statusName: 'To do', defaultStage: 'todo' },
      {
        scopeNodeId: '',
        statusName: 'Ready for Refinement',
        defaultStage: 'todo',
      },
    ]);

    const restaged = scoped.withOverrides([
      { scopeNodeId: '', statusName: 'Ready for Refinement', stage: 'review' },
      { scopeNodeId: '', statusName: 'To do', stage: 'doing' },
    ]);

    expect(restaged.initiatives.map(({ stage }) => stage)).toEqual([
      'doing',
      'doing',
    ]);
    expect(restaged.epics.map(({ stage }) => stage)).toEqual([
      'review',
      'review',
    ]);
    expect(restaged.tickets.map(({ stage }) => stage)).toEqual([
      'review',
      'review',
      'review',
    ]);
  });
});
