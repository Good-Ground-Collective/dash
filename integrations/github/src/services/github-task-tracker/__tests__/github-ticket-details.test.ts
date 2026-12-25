import type { TrackerQuery } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  mappedFields,
  TrackerFieldNodes,
} from '#src/__tests__/support/tracker-field-nodes/tracker-field-nodes.ts';
import { TrackerGithub } from '#src/__tests__/support/tracker-github.ts';
import { TrackerNodes } from '#src/__tests__/support/tracker-nodes.ts';

const query: TrackerQuery = {
  installationId: '42',
  account: { login: 'acme', kind: 'organization' },
  projectIds: ['PVT_1', 'PVT_2'],
};

describe('GithubTaskTracker ticket details', () => {
  it('asks for the details of the tickets found, a hundred ids at a time', async () => {
    const tickets = (first: number) =>
      Array.from({ length: 50 }, (_, index) =>
        TrackerNodes.ticket({ number: first + index }),
      );
    const github = TrackerGithub.withEpics([
      TrackerNodes.epicItem({ number: 1, tickets: tickets(1000) }),
      TrackerNodes.epicItem({ number: 2, tickets: tickets(2000) }),
      TrackerNodes.epicItem({
        number: 3,
        tickets: [TrackerNodes.ticket({ number: 3000 })],
      }),
    ]);

    const snapshot = await github.tracker().read(query);

    expect(snapshot.tickets).toHaveLength(101);
    expect(
      github
        .callsTo('DashTicketDetails')
        .map(
          ({ variables }) => z.array(z.string()).parse(variables['ids']).length,
        ),
    ).toEqual([100, 1]);
  });

  it('asks GitHub for enough assignees that a ticket with seven keeps all seven', async () => {
    const assignees = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const github = TrackerGithub.withTicketAssignees(assignees);

    const snapshot = await github.tracker().read(query);

    expect(snapshot.tickets[0]?.assignees).toEqual(assignees);
  });

  it('keeps a ticket whose details GitHub answers with null because it vanished since the epics were read', async () => {
    const github = TrackerGithub.withEpics([
      TrackerNodes.epicItem({
        number: 1,
        tickets: [
          TrackerNodes.ticket({
            number: 11,
            assignees: ['ada'],
            comment: '2026-11-22T10:00:00Z',
          }),
        ],
      }),
    ]).on({
      operation: 'DashTicketDetails',
      reply: () => ({
        data: { rateLimit: TrackerNodes.rateLimit(), nodes: [null] },
        errors: [{ type: 'NOT_FOUND', message: 'Could not resolve to a node' }],
      }),
    });

    const snapshot = await github.tracker().read(query);

    expect(snapshot.tickets).toHaveLength(1);
    expect(snapshot.tickets[0]?.assignees).toEqual([]);
    expect(snapshot.tickets[0]?.priority).toBeNull();
    expect(snapshot.activity).toEqual([]);
  });
});

const mappedQuery: TrackerQuery = {
  ...query,
  fieldMapping: { Acme: mappedFields },
};

describe('GithubTaskTracker ticket details of a mapped organization', () => {
  it('asks for the mapped fields by name and reports the priority value and due date', async () => {
    const github = TrackerFieldNodes.organisation([
      [
        TrackerFieldNodes.ticket({
          number: 11,
          items: [
            { projectNumber: 1, priority: 'Sev 1', dueDate: '2026-12-31' },
          ],
        }),
      ],
    ]);

    const snapshot = await github.tracker().read(mappedQuery);

    expect(github.callsTo('DashMappedTicketDetails')[0]?.variables).toEqual({
      ids: ['I_11'],
      priorityField: 'Severity',
      dueField: 'Deadline',
      withPriority: true,
      withDue: true,
    });
    expect(github.callsTo('DashTicketDetails')).toEqual([]);
    expect(snapshot.tickets[0]).toMatchObject({
      priority: null,
      priorityRaw: 'Sev 1',
      priorityFieldId: 'Severity',
      dueDate: '2026-12-31',
    });
  });
});

describe('GithubTaskTracker ticket details across an organization’s Projects', () => {
  it('applies one mapping to the Projects the organization owns, and keeps the label where a Project lacks the field', async () => {
    const github = TrackerFieldNodes.organisation([
      [
        TrackerFieldNodes.ticket({
          number: 11,
          items: [{ projectNumber: 1, priority: 'Sev 1' }],
        }),
      ],
      [
        TrackerFieldNodes.ticket({
          number: 21,
          items: [{ projectNumber: 2, priority: 'Sev 2' }],
        }),
        TrackerFieldNodes.ticket({
          number: 22,
          items: [
            {
              projectNumber: 2,
              hasPriorityField: false,
              dueDate: '2026-12-30',
            },
          ],
        }),
        TrackerFieldNodes.ticket({
          number: 23,
          items: [{ projectNumber: 2 }],
        }),
      ],
    ]);

    const snapshot = await github.tracker().read(mappedQuery);

    expect(github.callsTo('DashMappedTicketDetails')).toHaveLength(1);
    expect(
      snapshot.tickets.map((ticket) => [
        ticket.externalId,
        ticket.priority,
        ticket.priorityRaw,
        ticket.dueDate,
      ]),
    ).toEqual([
      ['I_11', null, 'Sev 1', null],
      ['I_21', null, 'Sev 2', null],
      ['I_22', 'P3', undefined, '2026-12-30'],
      ['I_23', null, null, null],
    ]);
  });
});

describe('GithubTaskTracker ticket details by Project placement and mapping', () => {
  it('takes a ticket in two Projects from its item in the Project its epic is first in', async () => {
    const github = TrackerFieldNodes.organisation([
      [
        TrackerFieldNodes.ticket({
          number: 11,
          items: [
            { projectNumber: 2, priority: 'Sev 2', dueDate: '2026-12-20' },
            { projectNumber: 1, priority: 'Sev 1', dueDate: '2026-12-31' },
          ],
        }),
      ],
      [],
    ]);

    const snapshot = await github.tracker().read(mappedQuery);

    expect(snapshot.tickets[0]).toMatchObject({
      priorityRaw: 'Sev 1',
      dueDate: '2026-12-31',
    });
  });

  it('keeps the label priority and no due date for an organization with nothing mapped', async () => {
    const github = TrackerFieldNodes.organisation([
      [
        TrackerFieldNodes.ticket({
          number: 11,
          items: [
            { projectNumber: 1, priority: 'Sev 1', dueDate: '2026-12-31' },
          ],
        }),
      ],
    ]);

    const snapshot = await github
      .tracker()
      .read({ ...query, fieldMapping: { globex: mappedFields } });

    expect(github.callsTo('DashMappedTicketDetails')).toEqual([]);
    expect(snapshot.tickets[0]).toMatchObject({
      priority: 'P3',
      dueDate: null,
    });
    expect(snapshot.tickets[0]).not.toHaveProperty('priorityRaw');
  });
});
